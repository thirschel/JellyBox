import { z } from 'zod/mini'
import { SHA_ALGORITHMS } from '../tools/generate'
import { DEFAULT_CLEANUP_OPTIONS } from '../tools/text'

export const MAX_RECIPE_STEPS = 20
export const RECIPE_INPUT_LIMIT = 100_000
export const RECIPE_OUTPUT_LIMIT = 500_000
export const RECIPE_NAME_LIMIT = 80
export const RECIPE_ROUTE = 'build-a-tool'

const caseModes = z.enum(['lower', 'upper', 'title', 'camel', 'snake', 'kebab', 'constant', 'dot', 'pascal', 'path'])
const base64Variant = z.enum(['standard', 'url'])
const recipeStepSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('cleanup'),
    trimLines: z.boolean(),
    collapseSpaces: z.boolean(),
    removeBlankLines: z.boolean(),
    deduplicate: z.boolean(),
    sort: z.enum(['none', 'ascending', 'descending']),
  }),
  z.strictObject({ operation: z.literal('case'), mode: caseModes }),
  z.strictObject({ operation: z.literal('yaml-to-json') }),
  z.strictObject({ operation: z.literal('json-to-yaml') }),
  z.strictObject({ operation: z.literal('json-sort') }),
  z.strictObject({ operation: z.literal('json-format'), indent: z.enum(['2', '4', 'tab']) }),
  z.strictObject({ operation: z.literal('json-minify') }),
  z.strictObject({ operation: z.literal('base64-encode'), variant: base64Variant }),
  z.strictObject({ operation: z.literal('base64-decode'), variant: base64Variant }),
  z.strictObject({ operation: z.literal('url-encode') }),
  z.strictObject({ operation: z.literal('url-decode') }),
  z.strictObject({ operation: z.literal('hash'), algorithm: z.enum(SHA_ALGORITHMS) }),
])

export const recipeStepsSchema = z.array(recipeStepSchema).check(z.minLength(1), z.maxLength(MAX_RECIPE_STEPS))
export const savedRecipeSchema = z.strictObject({
  id: z.uuidv4(),
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(RECIPE_NAME_LIMIT)),
  steps: recipeStepsSchema,
})

export type RecipeStep = z.infer<typeof recipeStepSchema>
export type SavedRecipe = z.infer<typeof savedRecipeSchema>
type RecipeFormat = 'json' | 'yaml'

export const RECIPE_OPERATIONS: {
  [Operation in RecipeStep['operation']]: {
    name: string
    initial: Extract<RecipeStep, { operation: Operation }>
    format?: RecipeFormat
  }
} = {
  cleanup: { name: 'Text cleanup', initial: { operation: 'cleanup', ...DEFAULT_CLEANUP_OPTIONS } },
  case: { name: 'Case converter', initial: { operation: 'case', mode: 'lower' } },
  'yaml-to-json': { name: 'YAML to JSON', initial: { operation: 'yaml-to-json' }, format: 'json' },
  'json-to-yaml': { name: 'JSON to YAML', initial: { operation: 'json-to-yaml' }, format: 'yaml' },
  'json-sort': { name: 'Sort JSON keys', initial: { operation: 'json-sort' }, format: 'json' },
  'json-format': { name: 'Format JSON', initial: { operation: 'json-format', indent: '2' }, format: 'json' },
  'json-minify': { name: 'Minify JSON', initial: { operation: 'json-minify' }, format: 'json' },
  'base64-encode': { name: 'Base64 encode', initial: { operation: 'base64-encode', variant: 'standard' } },
  'base64-decode': { name: 'Base64 decode', initial: { operation: 'base64-decode', variant: 'standard' } },
  'url-encode': { name: 'URL component encode', initial: { operation: 'url-encode' } },
  'url-decode': { name: 'URL component decode', initial: { operation: 'url-decode' } },
  hash: { name: 'Text hashing', initial: { operation: 'hash', algorithm: 'SHA-256' } },
}

export function recipeHref(id?: string) {
  return id ? `#${RECIPE_ROUTE}/${id}` : `#${RECIPE_ROUTE}`
}
