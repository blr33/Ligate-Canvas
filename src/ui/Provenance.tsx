import { parentsOf, relationTo } from '../core/lineage';
import { isDna, type Item } from '../core/types';

/**
 * Where this sequence came from, on the sequence itself: the files it was
 * made from, how, and the primers it carries, each one a link. A construct
 * should answer "what is this?" without opening its history.
 */
export default function Provenance({ doc, items, onOpen, onShowPrimers }: {
  doc: Item;
  items: Item[];
  onOpen: (id: string) => void;
  onShowPrimers: () => void;
}) {
  const parentIds = parentsOf(doc);
  const parents = parentIds.map((id) => items.find((i) => i.id === id)).filter((i) => i !== undefined);
  const missing = parentIds.length - parents.length;
  if (parentIds.length === 0) return null;

  const how = parents[0] ? relationTo(doc, parents[0].id) : 'made from';
  const link = 'underline decoration-dotted underline-offset-2 hover:text-teal';

  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 border-b border-current/10 bg-current/3 px-4 py-1 text-[11px]">
      <span className="opacity-60">{`Made by ${how} from`}</span>
      {parents.map((parent, i) => (
        <span key={parent.id}>
          <button className={link} onClick={() => onOpen(parent.id)}>{parent.name}</button>
          {i < parents.length - 1 && <span className="opacity-60">,</span>}
        </span>
      ))}
      {missing > 0 && (
        <span className="opacity-60">
          {parents.length > 0 ? `and ${missing} file${missing === 1 ? '' : 's'} no longer open` : `${missing} file${missing === 1 ? '' : 's'} no longer open`}
        </span>
      )}
      {isDna(doc) && doc.primers.length > 0 && (
        <>
          <span className="opacity-60">· primers</span>
          {(isDna(doc) ? doc.primers : []).slice(0, 3).map((primer) => (
            <button key={primer.id} className={link} onClick={onShowPrimers}>{primer.name}</button>
          ))}
          {isDna(doc) && doc.primers.length > 3 && (
            <button className="opacity-60 hover:opacity-100" onClick={onShowPrimers}>
              {`and ${doc.primers.length - 3} more`}
            </button>
          )}
        </>
      )}
    </p>
  );
}
