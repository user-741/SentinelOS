import { FlatCompat } from "@eslint/eslintrc";
const compat = new FlatCompat({ baseDirectory: import.meta.dirname });
export default [
  { ignores: ["src/generated/**", ".next/**", "agent/**", "desktop/app/**", "desktop/stage/**", "desktop/dist/**", "desktop/vendor/**", "relay/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
];
