"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  addPanelFromLibraryAction,
  searchLibraryAction,
  type LibraryHit,
} from "@/lib/actions/catalogue";

/**
 * Search the panel library (every make and model on the CEC list) and pick
 * one for this design; it's copied into the catalogue on the way.
 */
export function PanelPicker({
  onPicked,
}: {
  onPicked: (productId: string, note?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<LibraryHit[]>([]);
  const [total, setTotal] = useState(0);
  const [searched, setSearched] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setTotal(0);
      return;
    }
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = await searchLibraryAction(q);
      if (n !== seq.current) return;
      setHits(r.hits);
      setTotal(r.total);
      setSearched(q);
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  function pick(h: LibraryHit) {
    setError(null);
    startBusy(async () => {
      const r = await addPanelFromLibraryAction(h.id);
      if (r.error || !r.productId)
        return setError(r.error ?? "That panel couldn't be added.");
      setQuery("");
      setHits([]);
      onPicked(r.productId, r.note);
    });
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor="panel-library"
        className="text-[13px] font-semibold text-ink-2"
      >
        Find a panel
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3"
          aria-hidden
        />
        <input
          id="panel-library"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Make, model or watts, e.g. aiko 450"
          autoComplete="off"
          aria-describedby="panel-library-hint"
          className="h-10 w-full rounded-md border border-input bg-card pr-3 pl-9 text-sm"
        />
      </div>
      <p id="panel-library-hint" className="text-xs text-muted-foreground">
        From the panel library. Choosing one adds it to your products; set its
        price there later.
      </p>
      {error && (
        <p role="alert" className="text-[13px] text-red-700">
          {error}
        </p>
      )}
      {hits.length > 0 && (
        <ul
          aria-label="Panels found"
          className="max-h-64 overflow-auto rounded-md border"
        >
          {hits.map((h) => (
            <li key={h.id} className="border-b last:border-b-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => pick(h)}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-subtle disabled:opacity-50"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{h.make}</span>
                  <span className="block truncate text-xs text-ink-3">
                    {h.model}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-ink-2">
                  {h.specs.watts_peak ? `${h.specs.watts_peak} W` : ""}
                  {h.inCatalogue && (
                    <span className="ml-1.5 font-normal text-ink-3">
                      in products
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {searched === query.trim() && searched.length >= 2 && !hits.length && (
        <p className="text-xs text-muted-foreground">
          No panels match “{query.trim()}”.
        </p>
      )}
      {total > hits.length && (
        <p className="text-xs text-muted-foreground">
          Showing {hits.length} of {total}: add more words to narrow it down.
        </p>
      )}
    </div>
  );
}
