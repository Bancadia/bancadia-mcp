import manifest from '../../docs/v2-tool-manifest.json'

export const TOOLS_V2 = manifest.tools
export const V2_TOOL_NAMES: ReadonlySet<string> = new Set(TOOLS_V2.map((t) => t.name))

// Also spelled out in the manifest (fees_by_type, get_listing); tools-list test keeps them equal.
export const FX_FEE_DEFINITION = 'foreign_transaction = what a USD-funded business pays on top of the converted amount (not part of the fee) for a card purchase in another currency, whatever the bank calls it (foreign transaction, currency conversion, FX mark-up). Percent; amount_status free = truly zero, not_published = charge mentioned, no rate.'
