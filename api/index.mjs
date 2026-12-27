// ============================================================================
// VERCEL SERVERLESS FUNCTION ENTRYPOINT — KSG ONLINE CERTIFICATE SYSTEM API
// Handles all /api/* requests on Vercel Node.js 26 Fluid Compute.
// ============================================================================

import { vercelHandler } from '../server/index.mjs';

export default async function handler(req, res) {
  return vercelHandler(req, res);
}
