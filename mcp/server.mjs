#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { isSolvable, parseLevel, repairLevel } from '../lib/core/index.js'

const server = new McpServer({ name: 'tiltcanvas', version: '1.0.0' })
const levelInput = z.object({
  level: z.record(z.string(), z.unknown())
    .describe('Level v1: version (1), size, heights (size × size integers, row by row), start {x,z}, goal {x,z}, friction, parTime, sourceCredit. See schema/level.schema.json.'),
}).strict()

function respond(action) {
  return async input => {
    try {
      const result = await action(input)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }
    } catch (error) {
      return { content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true }
    }
  }
}

server.registerTool('image_to_level', {
  description: 'Generate a playable Level v1 from a local PNG or JPEG. The model runs locally.',
  inputSchema: z.object({ path: z.string().min(1) }).strict(),
}, respond(async ({ path }) => {
  const { imageToLevel } = await import('../lib/node/image.js')
  const result = await imageToLevel(path)
  if (!result.solvable) throw new Error('Could not make a solvable level.')
  return result.level
}))

server.registerTool('check_level', {
  description: 'Test whether a Level v1 is reachable. Returns solvable and the route cells.',
  inputSchema: levelInput,
}, respond(({ level }) => isSolvable(parseLevel(level))))

server.registerTool('repair_level', {
  description: 'Carve a gentle route if needed. Returns the level, route, changed cell count, and maximum height change.',
  inputSchema: levelInput,
}, respond(({ level }) => repairLevel(parseLevel(level))))

await server.connect(new StdioServerTransport())
