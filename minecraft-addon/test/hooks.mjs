const FAKE = new URL('./fake-minecraft.mjs', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('@minecraft/')) return { url: FAKE, shortCircuit: true };
  return next(specifier, context);
}
