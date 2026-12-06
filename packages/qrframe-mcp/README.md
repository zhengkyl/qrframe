# qrframe-mcp

An [MCP](https://modelcontextprotocol.io) server that lets AI agents design QR codes with [qrframe](../qrframe), look at the result, and check that it still scans.

The agent does the creative work: picking presets, tuning params, writing new presets. This server renders the designs and scan-checks them, so the agent can iterate on what it sees instead of guessing.

## Setup

Requires Node 22.15 or later.

Claude Code:

```sh
claude mcp add qrframe -- npx -y qrframe-mcp
```

Claude Desktop, Cursor and other clients take a config entry like this:

```json
{
  "mcpServers": {
    "qrframe": { "command": "npx", "args": ["-y", "qrframe-mcp"] }
  }
}
```

## Tools

| Tool              |                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `list_presets`    | Built-in designs with their descriptions and params                                                                                |
| `get_preset`      | Source code of a built-in preset, to copy and modify                                                                               |
| `authoring_guide` | How to write a preset, and how to keep it scannable                                                                                |
| `render`          | Render a built-in preset, a preset file or inline code. Returns a PNG, the full params and a scan report. Can save the SVG or PNG. |

### Scan check

Each render is decoded under five conditions: large, medium and small sizes, out of focus, and dim with sensor noise. Each condition is tried with two decoders. The verdict is judged on zxing; jsQR is reported as a compatibility signal.

- **zxing-cpp**, a strong decoder, close to a good phone camera app.
- **jsQR**, a weak one, closer to older or web-based scanners.

The verdict is **reliable** (zxing reads every condition), **fragile** (decodes cleanly but fails some harder conditions) or **unreadable**. It's a fast, repeatable signal for iteration, not a replacement for testing with real phones.

## Running preset code

`render` with `file` or `code` runs JavaScript the agent wrote, on your machine. Each render runs in a fresh worker thread with these limits:

- a 10 second timeout and a 512 MB memory cap
- no `fetch` or other network globals
- imports limited to `qrframe` and relative files

These limits stop accidents, like an infinite loop or a preset that tries to load a library from a CDN. **It is not a security sandbox**: code written to escape it can. Only render code you'd be willing to run yourself.

## Development

From the repository root:

```sh
pnpm install
pnpm build:packages
pnpm test
```

To try your local build in Claude Code:

```sh
claude mcp add qrframe-dev -- node /absolute/path/to/qrframe/packages/qrframe-mcp/dist/index.js
```
