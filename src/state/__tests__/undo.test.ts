import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../store';

function reset() {
  // A fresh start for each test: empty everything the undo history tracks,
  // then clear the history by undoing until there is nothing left.
  useStore.setState({
    documents: [], proteins: [], notes: [], folders: [], folderOf: {}, oligos: [], alignments: [],
    activeId: null, selection: null,
  });
  for (let i = 0; i < 200 && useStore.getState().canUndo(); i++) useStore.getState().undo();
  useStore.setState({
    documents: [], proteins: [], notes: [], folders: [], folderOf: {}, oligos: [], alignments: [],
    activeId: null, selection: null,
  });
  while (useStore.getState().canUndo()) useStore.getState().undo();
}

describe('undo', () => {
  beforeEach(reset);

  it('has nothing to undo at the start', () => {
    expect(useStore.getState().canUndo()).toBe(false);
  });

  it('puts back a sequence that was created', async () => {
    useStore.getState().createSequence('pTest', 'plasmid', 'ATGC');
    expect(useStore.getState().documents).toHaveLength(1);
    useStore.getState().undo();
    expect(useStore.getState().documents).toHaveLength(0);
  });

  it('redoes what it undid', () => {
    useStore.getState().createSequence('pTest', 'plasmid', 'ATGC');
    useStore.getState().undo();
    expect(useStore.getState().canRedo()).toBe(true);
    useStore.getState().redo();
    expect(useStore.getState().documents.map((d) => d.name)).toEqual(['pTest']);
  });

  it('covers annotations as well as bases', async () => {
    const doc = useStore.getState().createSequence('pTest', 'plasmid', 'ATGCATGCATGC');
    await new Promise((r) => setTimeout(r, 1000));
    useStore.getState().addFeature({ name: 'thing', type: 'misc_feature', start: 0, end: 4, strand: 1 });
    expect(useStore.getState().active()?.features).toHaveLength(1);
    useStore.getState().undo();
    expect(useStore.getState().documents.find((d) => d.id === doc.id)?.features).toHaveLength(0);
  });

  it('covers the primer repository and folders too', async () => {
    useStore.getState().addOligos([{ id: 'o1', name: 'M13', sequence: 'GTAAAACGACGGCCAGT' }]);
    await new Promise((r) => setTimeout(r, 1000));
    useStore.getState().createFolder('Cloning');
    expect(useStore.getState().folders).toHaveLength(1);
    useStore.getState().undo();
    expect(useStore.getState().folders).toHaveLength(0);
    expect(useStore.getState().oligos).toHaveLength(1);
    useStore.getState().undo();
    expect(useStore.getState().oligos).toHaveLength(0);
  });

  it('treats a run of changes of the same kind as one step', () => {
    const note = useStore.getState().createNote('Day 1');
    // Typing: several changes to the same part of the state in quick succession.
    for (const text of ['a', 'ab', 'abc']) {
      useStore.getState().updateNote(note.id, (n) => ({
        ...n,
        blocks: [{ id: 'b', kind: 'text', text }],
      }));
    }
    useStore.getState().undo();
    const after = useStore.getState().notes.find((n) => n.id === note.id);
    const block = after?.blocks.find(b=>b.kind==='text');
    expect(block && block.kind === 'text' ? block.text : 'gone').toBe('');
  });

  it('forgets the redo once something else is done', () => {
    useStore.getState().createSequence('one', 'linear', 'ATGC');
    useStore.getState().undo();
    useStore.getState().createSequence('two', 'linear', 'ATGC');
    expect(useStore.getState().canRedo()).toBe(false);
  });

  it('says so when there is nothing to undo', () => {
    useStore.getState().undo();
    expect(useStore.getState().statusMessage).toBe('Nothing to undo.');
  });
});
