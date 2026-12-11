// Local Node loads the API TypeScript directly. Those files import the
// compiled `.js` names that Vercel runs, so map a missing `.js` file to `.ts`.
export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith(".js")) {
    try {
      return await nextResolve(specifier.slice(0, -3) + ".ts", context)
    } catch {
      // The compiled file exists, or this is a real JavaScript package.
    }
  }
  return nextResolve(specifier, context)
}
