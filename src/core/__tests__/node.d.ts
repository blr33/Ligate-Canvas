// The two Node functions the tests use to read fixture files. The app itself
// runs in a browser, so Node's full type definitions are not installed.
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
}
declare module 'node:url' {
  export function fileURLToPath(url: URL): string;
}
