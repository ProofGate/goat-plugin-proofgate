import { PluginBase, Chain, WalletClientBase, ToolBase } from '@goat-sdk/core';

/**
 * @proofgate/goat-plugin
 *
 * Transaction validation guardrails for GOAT AI agents.
 * Validates transactions before execution to prevent exploits.
 *
 * @see https://www.proofgate.xyz
 */

interface ProofGateConfig {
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
interface ValidationRequest {
    chainId: number;
    from: string;
    to: string;
    data: string;
    value: string;
}
interface ValidationCheck {
    check: string;
    passed: boolean;
    message: string;
    severity: "info" | "warning" | "critical";
}
interface ValidationResult {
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
declare class ProofGateService {
    private config;
    constructor(config: ProofGateConfig);
    private log;
    /**
     * Validate a transaction before execution
     */
    validate(request: ValidationRequest): Promise<ValidationResult>;
    /**
     * Validate and throw if unsafe (when autoBlock is enabled)
     */
    validateOrThrow(request: ValidationRequest): Promise<ValidationResult>;
}
declare class ProofGatePlugin extends PluginBase {
    private service;
    private config;
    constructor(config: ProofGateConfig);
    supportsChain(chain: Chain): boolean;
    getTools(walletClient: WalletClientBase): ToolBase[];
    /**
     * Get the underlying service for direct API access
     */
    getService(): ProofGateService;
}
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
declare function proofgate(config: ProofGateConfig): ProofGatePlugin;

export { type ProofGateConfig, ProofGatePlugin, ProofGateService, type ValidationCheck, type ValidationRequest, type ValidationResult, proofgate as default, proofgate };
