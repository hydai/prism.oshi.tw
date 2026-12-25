// Keep the parser and its TypeScript 6 API in this package. The project service
// gets the AST and type information from the TypeScript 7 binary in @typescript/native.
export { default as tseslint } from 'typescript-eslint';

export function nativeParserOptions(tsconfigRootDir) {
  return { tsconfigRootDir, projectService: { EXPERIMENTAL_backend: 'tsgo' } };
}
