# MCP for agents

Jellybox exposes 43 text and data tools through the Model Context Protocol (MCP). Both transports use the same tool logic as the browser.

## Enable local HTTP in Settings

1. Run the full Jellybox service with [Docker](docker.md) or on [Linux](development.md#native-service-development-on-linux). Open Jellybox on your loopback address, such as `http://localhost:8080`.
2. Open **Settings**, find **Agent access (MCP)**, and turn on **HTTP MCP server**.
3. Use **Copy VS Code configuration** to configure VS Code. For another compatible client, use the displayed Streamable HTTP URL (`/mcp` on the same origin) and send the displayed `Authorization: Bearer …` header with every request. Use a client that supports a custom HTTP header.

The HTTP endpoint is off by default and after each server restart. Turning it off revokes the key for all clients. Turning it back on generates a new key; update the configuration in each client. The switch applies to the running Jellybox server, not just this tab or browser. Resetting local browser data does not change it.

The browser switch is available only on a localhost-only instance. A trusted local process with access to that instance can manage it. The connection key is not a user account or multi-tenant access control. Never put it in a URL or check it into source control.

## Enable HTTP MCP on the LAN

1. Set up [the LAN stack](docker.md#run-on-your-local-network). Choose a connection key of at least 16 characters: letters, numbers, spaces, and keyboard symbols all work. A password-manager password is fine, or generate a random key:

   ```sh
   # Linux, macOS, or Raspberry Pi OS
   openssl rand -hex 32
   ```

   ```powershell
   # Windows PowerShell
   $bytes = [byte[]]::new(32); [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes); [Convert]::ToBase64String($bytes)
   ```

2. Set the key as `JELLYBOX_MCP_TOKEN` in Portainer's stack environment variables and deploy the stack. With no key, LAN MCP stays off. If the key is too short or uses unsupported characters, such as emoji, the web container logs the problem and doesn't start. Browser Settings cannot display, set, or revoke the key.
3. In a compatible MCP client on the LAN, set the Streamable HTTP URL to `http://192.168.1.125:5174/mcp` (use your configured host and port). Configure the `Authorization: Bearer YOUR_CONNECTION_KEY` header. The browser and PDF tools do not need a key.

To revoke or rotate access, clear or replace `JELLYBOX_MCP_TOKEN` and redeploy. Use LAN HTTP only on a trusted network: the key and tool data are sent unencrypted. Use the [HTTPS setup](docker.md#run-on-your-local-network) for sensitive data or if your client requires HTTPS.

## Use stdio instead

From a checkout with Node.js 24:

```powershell
npm ci
npm run build:mcp
```

In the MCP client, use `node` as the command and the absolute path to `build\mcp\index.js` as the only argument. Keep the sibling `assets` directory with the entry. For example, in VS Code:

```json
{
  "servers": {
    "jellybox": {
      "type": "stdio",
      "command": "node",
      "args": ["C:\\path\\to\\JellyBox\\build\\mcp\\index.js"]
    }
  }
}
```

The MCP client starts and stops stdio independently of the Settings switch. Launch `node` directly, not through an npm script: stdout carries MCP messages.

## Tools and data

| Area | MCP tool names |
| --- | --- |
| JSON, YAML, and CSV export | `json_format`, `json_minify`, `json_validate`, `json_sort`, `json_flatten`, `json_diff`, `json_string`, `json_to_csv`, `yaml_json` |
| Text encodings | `base32`, `base64`, `rot13`, `morse`, `utf8_hex`, `utf8_binary`, `utf8_decimal`, `utf8_octal`, `html_entities`, `unicode_escapes` |
| URL and hostname tools | `url_component`, `url_parse`, `idn_inspect`, `url_tracking_clean`, `query_string` |
| Text and Unicode | `unicode_code_points`, `unicode_normalize`, `regex_escape`, `text_counts`, `text_case`, `text_cleanup`, `line_diff` |
| SQLite generation | `sql_in`, `sql_insert` (no execution or database access) |
| Hashes and UUIDs | `text_hash`, `uuid_generate` |
| Converters and references | `timestamp_convert`, `unit_convert`, `number_base`, `ascii_reference`, `mime_http_reference`, `semver_calculate`, `chmod_calculate`, `ipv4_cidr` |

For `text_case`, pass one of `lower`, `upper`, `title`, `camel`, `snake`, `kebab`, `constant`, `dot`, `pascal`, or `path` as `mode`. The four additional identifier presets produce CONSTANT_CASE, dot.case, PascalCase, and path/case using the [browser's casing rules](tools/case.md). Path case produces inert slash-delimited text, not a filesystem-safe path.

Use the client's tool list for argument schemas. Each tool returns the complete result as an MCP text block. Pass JSON documents as raw text to preserve duplicate keys and number spelling where supported. Each text argument accepts at most 65,536 UTF-16 code units, and successful results are limited to 131,072. Individual tools can be stricter. HTTP request bodies are limited to 1 MiB.

MCP cannot read browser state or saved files. XML, password and random string generation, HMAC, JWT decoding, interactive previews, arbitrary regex execution, and file-based CSV, archive, image, and native PDF workflows are not exposed. The Node service does not store MCP inputs and outputs, but the client may send them to its model provider. Avoid passing secrets, including URLs with credentials or sensitive query parameters.

The runtime image retains license texts for bundled MCP dependencies under `/opt/jellybox-mcp-licenses/`.
