import { describe, expect, it } from 'vitest';
import config from '../../../src-tauri/tauri.conf.json';

describe('desktop window', () => {
  it('leaves file drops to the page, so dropping a file opens it', () => {
    // With Tauri's own drag and drop on, the window swallows dropped files
    // and the page never sees them.
    for (const window of config.app.windows) expect(window.dragDropEnabled).toBe(false);
  });
});
