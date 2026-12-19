import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createTextTiltMcpServer } from './server.js';

async function main() {
  const server = createTextTiltMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[TextTilt MCP] Server running on stdio');
}

main().catch((error) => {
  console.error('[TextTilt MCP] Fatal error:', error);
  process.exit(1);
});
