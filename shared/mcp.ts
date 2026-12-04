export const MCP_PATH = '/mcp'
export const MCP_SETTINGS_PATH = '/api/mcp/v1/settings'
export const MCP_SETTINGS_HEADER = 'x-jellybox-mcp'
export const MCP_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

export type McpSettings = { enabled: false } | { enabled: true; token: string }

export function isMcpSettings(value: unknown): value is McpSettings {
  return typeof value === 'object' && value !== null && 'enabled' in value
    && (value.enabled === false || (value.enabled === true && 'token' in value
      && typeof value.token === 'string' && MCP_TOKEN_PATTERN.test(value.token)))
}
