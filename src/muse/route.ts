import { createSurface } from '../lib/surface'
import { TEXT_ONLY_TOOL_LIST } from '../chatgpt/tools'

// Meta's Muse connector. It renders no MCP Apps widget, so: text-only tool definitions, no resources, and the
// data in the text block as on /claude/mcp. Sessions are optional here too (Muse may not echo the id).
export default createSurface({ channel: 'muse', toolList: TEXT_ONLY_TOOL_LIST, inlineData: true, sessions: true, widget: false })
