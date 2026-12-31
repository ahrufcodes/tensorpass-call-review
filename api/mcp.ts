import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleMcp } from '../mcp.ts';

export default (request: IncomingMessage, response: ServerResponse) => handleMcp(request, response);
