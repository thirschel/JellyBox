import { z } from 'zod/mini'
import { generateUuids } from '../tools/generate'
import { RECIPE_NAME_LIMIT, recipeStepsSchema, savedRecipeSchema } from './model'
import type { RecipeStep, SavedRecipe } from './model'

export const RECIPE_STORAGE_KEY = 'jellybox.recipes.v1'
const MAX_SAVED_RECIPES = 50
const MAX_STORAGE_UNITS = 256_000
const librarySchema = z.strictObject({
  version: z.literal(1),
  recipes: z.array(savedRecipeSchema).check(
    z.maxLength(MAX_SAVED_RECIPES),
    z.refine<SavedRecipe[]>((recipes) => new Set(recipes.map((recipe) => recipe.id)).size === recipes.length),
  ),
})

function readRecipes(): SavedRecipe[] {
  let stored: string | null
  try {
    stored = window.localStorage.getItem(RECIPE_STORAGE_KEY)
  } catch {
    throw new Error('Saved tools could not be read. Check your browser storage permissions.')
  }
  if (stored === null) return []
  try {
    if (stored.length <= MAX_STORAGE_UNITS) return librarySchema.parse(JSON.parse(stored)).recipes
  } catch {
    throw new Error('Saved tools use an invalid or unsupported format. Jellybox has not changed them.')
  }
  throw new Error('Saved tools exceed the storage limit. Jellybox has not changed them.')
}

export function loadRecipeLibrary() {
  try {
    return { recipes: readRecipes(), error: '' }
  } catch (failure) {
    return { recipes: [], error: failure instanceof Error ? failure.message : 'Saved tools could not be read.' }
  }
}

function writeRecipes(recipes: SavedRecipe[]) {
  const stored = JSON.stringify({ version: 1, recipes })
  if (stored.length > MAX_STORAGE_UNITS) throw new Error('Saved tools exceed the storage limit. Delete a saved tool before trying again.')
  try {
    window.localStorage.setItem(RECIPE_STORAGE_KEY, stored)
  } catch {
    throw new Error('Saved tools could not be updated. Check browser storage permissions and available space.')
  }
  return recipes
}

export function saveRecipe(name: string, steps: RecipeStep[], previous: SavedRecipe | null) {
  const trimmedName = name.trim()
  if (!trimmedName || trimmedName.length > RECIPE_NAME_LIMIT) {
    throw new Error(`Enter a name between 1 and ${RECIPE_NAME_LIMIT} characters.`)
  }
  const parsed = recipeStepsSchema.safeParse(steps)
  if (!parsed.success) throw new Error('Add 1 to 20 supported steps with valid options before saving this recipe.')
  const recipes = readRecipes()
  if (previous) requireCurrentRecipe(recipes, previous)
  else if (recipes.length >= MAX_SAVED_RECIPES) throw new Error('This browser already has 50 saved tools. Delete one before saving another.')
  const id = previous?.id ?? generateUuids(1)[0]
  if (!id || (!previous && recipes.some((recipe) => recipe.id === id))) throw new Error('A new tool ID could not be created. Try saving again.')
  const recipe = { id, name: trimmedName, steps: parsed.data }
  return { recipe, recipes: writeRecipes([recipe, ...recipes.filter((item) => item.id !== id)]) }
}

function requireCurrentRecipe(recipes: SavedRecipe[], previous: SavedRecipe) {
  const current = recipes.find((recipe) => recipe.id === previous.id)
  if (!current) throw new Error('This tool was deleted in another tab. Return to Home to see your saved tools.')
  if (JSON.stringify(current) !== JSON.stringify(previous)) {
    throw new Error('This tool changed in another tab. Reopen it from Home before editing or deleting it.')
  }
}

export function deleteRecipe(previous: SavedRecipe) {
  const recipes = readRecipes()
  requireCurrentRecipe(recipes, previous)
  return writeRecipes(recipes.filter((recipe) => recipe.id !== previous.id))
}

export function clearRecipes() {
  try {
    window.localStorage.removeItem(RECIPE_STORAGE_KEY)
  } catch {
    throw new Error('Saved tools could not be deleted. Check browser storage permissions and retry.')
  }
}
