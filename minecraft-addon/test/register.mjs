// テストでは @minecraft/* の代わりに fake-minecraft.mjs を読み込ませる（node --import ./test/register.mjs）
import { register } from 'node:module';

register('./hooks.mjs', import.meta.url);
