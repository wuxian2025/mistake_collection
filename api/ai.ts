import { createAiHandler } from '../server/ai.ts'

export default { fetch: createAiHandler(process.env) }
