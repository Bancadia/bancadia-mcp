type Prop = { type?: string }
type InputSchema = { properties?: Record<string, Prop | undefined> }

const MAX_ARRAY_ITEMS = 50
const MAX_VALUE_LENGTH = 200
const DECIMAL = /^-?\d+(\.\d+)?$/

// Parses URL query params into tool args per the declared property types.
// number: plain decimal only; integer: whole number; object: key:number pairs; boolean: 'true'|'false'; array: comma-separated; string: as-is.
// Enum/required checks are left to validateArgs(). Unknown keys are errors.
export function parseQueryParams(
  searchParams: URLSearchParams,
  inputSchema: InputSchema
): { args: Record<string, unknown> } | { error: string } {
  const props = inputSchema.properties ?? {}
  const args: Record<string, unknown> = {}
  for (const key of new Set(searchParams.keys())) {
    const prop = props[key]
    if (!prop) {
      const valid = Object.keys(props).filter((k) => k !== 'balance_usd') // balance_usd: accepted old name, not advertised
      return { error: valid.length ? `Unknown query parameter '${key}'. Valid parameters: ${valid.join(', ')}` : 'This route takes no query parameters.' }
    }
    const values = searchParams.getAll(key)
    if (values.some((v) => v.length > MAX_VALUE_LENGTH)) {
      return { error: `Query parameter '${key}' is too long (max ${MAX_VALUE_LENGTH} characters per value)` }
    }
    if (prop.type === 'array') {
      const items = values.flatMap((v) => (v === '' ? [] : v.split(',')))
      if (items.length > MAX_ARRAY_ITEMS) {
        return { error: `Query parameter '${key}' has too many items (max ${MAX_ARRAY_ITEMS})` }
      }
      args[key] = items
      continue
    }
    if (values.length > 1) return { error: `Query parameter '${key}' must be given once` }
    const raw = values[0]!
    if (prop.type === 'number') {
      const n = DECIMAL.test(raw) ? Number(raw) : NaN
      if (!Number.isFinite(n)) return { error: `Invalid parameter '${key}': expected a finite decimal number` }
      args[key] = n
    } else if (prop.type === 'integer') {
      if (!/^-?\d+$/.test(raw)) return { error: `Invalid parameter '${key}': expected an integer` }
      args[key] = Number(raw)
    } else if (prop.type === 'object') {
      // key:number pairs, comma separated (min_limits=sub_accounts:12,daily_check_deposit_limit_usd:5000)
      const obj: Record<string, number> = {}
      for (const pair of raw === '' ? [] : raw.split(',')) {
        const [k, n, ...extra] = pair.split(':')
        if (!k || extra.length || n === undefined || !DECIMAL.test(n))
          return { error: `Invalid parameter '${key}': expected comma-separated key:number pairs, e.g. sub_accounts:12,daily_check_deposit_limit_usd:5000` }
        obj[k] = Number(n)
      }
      args[key] = obj
    } else if (prop.type === 'boolean') {
      if (raw !== 'true' && raw !== 'false') return { error: `Invalid parameter '${key}': expected true or false` }
      args[key] = raw === 'true'
    } else {
      args[key] = raw
    }
  }
  return { args }
}
