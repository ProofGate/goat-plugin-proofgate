/**
 * @proofgate/goat-plugin
 * 
 * Transaction validation guardrails for GOAT AI agents.
 * Validates transactions before execution to prevent exploits.
 * 
 * @see https://www.proofgate.xyz
 */

import { 
  PluginBase, 
  ToolBase,
  createTool,
  type Chain, 
  type EvmChain,
  type WalletClientBase 
} from "@goat-sdk/core";
import { z } from "zod";

// ============================================
// TYPES
// ============================================

export interface ProofGateConfig {
  /** Your ProofGate API key (starts with pg_live_) */
  apiKey: string;
  /** API base URL (default: https://www.proofgate.xyz) */
  apiUrl?: string;
  /** Optional guardrail/policy ID for stricter validation */
  guardrailId?: string;
  /** Auto-block unsafe transactions (default: true) */
  autoBlock?: boolean;
  /** Enable debug logging */
  debug?: boolean;
}

export interface ValidationRequest {
  chainId: number;
  from: string;
  to: string;
  data: string;
  value: string;
}

export interface ValidationCheck {
  check: string;
  passed: boolean;
  message: string;
  severity: "info" | "warning" | "critical";
}

export interface ValidationResult {
  validationId: string;
  result: "PASS" | "FAIL";
  passed: boolean;
  safe: boolean;
  reason: string;
  checks: ValidationCheck[];
  severity: "info" | "warning" | "critical";
  chainId: number;
  chainName: string;
  creditsRemaining?: number;
}

// ============================================
// PROOFGATE SERVICE
// ============================================

export class ProofGateService {
  private config: Required<ProofGateConfig>;

  constructor(config: ProofGateConfig) {
    if (!config.apiKey) {
      throw new Error("ProofGate API key is required");
    }
    if (!config.apiKey.startsWith("pg_")) {
      throw new Error("Invalid ProofGate API key format (should start with pg_)");
    }

    this.config = {
      apiKey: config.apiKey,
      apiUrl: config.apiUrl || "https://www.proofgate.xyz",
      guardrailId: config.guardrailId || "",
      autoBlock: config.autoBlock ?? true,
      debug: config.debug ?? false,
    };
  }

  private log(...args: unknown[]) {
    if (this.config.debug) {
      console.log("[ProofGate]", ...args);
    }
  }

  /**
   * Validate a transaction before execution
   */
  async validate(request: ValidationRequest): Promise<ValidationResult> {
    this.log("Validating transaction:", request);

    const response = await fetch(`${this.config.apiUrl}/api/validate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify({
        chainId: request.chainId,
        from: request.from,
        to: request.to,
        data: request.data || "0x",
        value: request.value || "0",
        ...(this.config.guardrailId && { guardrailId: this.config.guardrailId }),
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: "Unknown error" }));
      const errorMessage = (errorData as { error?: string }).error || response.statusText;
      throw new Error(`ProofGate validation failed: ${errorMessage}`);
    }

    const result = await response.json() as ValidationResult;
    this.log("Validation result:", result);

    return result;
  }

  /**
   * Validate and throw if unsafe (when autoBlock is enabled)
   */
  async validateOrThrow(request: ValidationRequest): Promise<ValidationResult> {
    const result = await this.validate(request);

    if (!result.safe && this.config.autoBlock) {
      const failedChecks = result.checks
        .filter(c => !c.passed)
        .map(c => c.check)
        .join(", ");
      throw new Error(
        `🚫 Transaction blocked by ProofGate: ${result.reason}\n` +
        `Failed checks: ${failedChecks}\n` +
        `Validation ID: ${result.validationId}`
      );
    }

    return result;
  }
}

// ============================================
// GOAT PLUGIN
// ============================================

export class ProofGatePlugin extends PluginBase {
  private service: ProofGateService;
  private config: ProofGateConfig;

  constructor(config: ProofGateConfig) {
    super("proofgate", []);
    this.config = config;
    this.service = new ProofGateService(config);
  }

  supportsChain(chain: Chain): boolean {
    return chain.type === "evm";
  }

  getTools(walletClient: WalletClientBase): ToolBase[] {
    const chain = walletClient.getChain();
    
    // Only support EVM chains
    if (chain.type !== "evm") {
      return [];
    }

    const evmChain = chain as EvmChain;
    const chainId = evmChain.id;
    const walletAddress = walletClient.getAddress();

    const validateTransactionTool = createTool(
      {
        name: "proofgate_validate_transaction",
        description: 
          "Validate a blockchain transaction before execution. " +
          "Use this BEFORE sending any transaction to check if it's safe. " +
          "Returns PASS if safe, FAIL if blocked by guardrails.",
        parameters: z.object({
          to: z.string().describe("Destination address (contract or wallet)"),
          data: z.string().optional().describe("Transaction calldata (hex string)"),
          value: z.string().optional().describe("Native token value in wei"),
        }),
      },
      async (params) => {
        const result = await this.service.validate({
          chainId,
          from: walletAddress,
          to: params.to,
          data: params.data || "0x",
          value: params.value || "0",
        });

        return {
          validationId: result.validationId,
          result: result.result,
          safe: result.safe,
          reason: result.reason,
          chainName: result.chainName,
          checks: result.checks.map(c => ({
            check: c.check,
            passed: c.passed,
            message: c.message,
          })),
        };
      }
    );

    const checkTransactionSafetyTool = createTool(
      {
        name: "proofgate_is_safe",
        description:
          "Quick safety check for a transaction. Returns true/false. " +
          "Use for simple go/no-go decisions before executing.",
        parameters: z.object({
          to: z.string().describe("Destination address"),
          data: z.string().optional().describe("Transaction calldata"),
          value: z.string().optional().describe("Value in wei"),
        }),
      },
      async (params) => {
        try {
          const result = await this.service.validateOrThrow({
            chainId,
            from: walletAddress,
            to: params.to,
            data: params.data || "0x",
            value: params.value || "0",
          });
          return { safe: true, reason: result.reason };
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          return { safe: false, reason: errorMessage };
        }
      }
    );

    return [validateTransactionTool, checkTransactionSafetyTool];
  }

  /**
   * Get the underlying service for direct API access
   */
  getService(): ProofGateService {
    return this.service;
  }
}

// ============================================
// FACTORY FUNCTION
// ============================================

/**
 * Create a ProofGate validation plugin for GOAT
 * 
 * @example
 * ```typescript
 * import { proofgate } from '@proofgate/goat-plugin';
 * 
 * const agent = createGoatAgent({
 *   plugins: [
 *     proofgate({ apiKey: 'pg_live_xxx' }),
 *     uniswap(),
 *     jupiter(),
 *   ],
 * });
 * ```
 */
export function proofgate(config: ProofGateConfig): ProofGatePlugin {
  return new ProofGatePlugin(config);
}

// Default export
export default proofgate;
