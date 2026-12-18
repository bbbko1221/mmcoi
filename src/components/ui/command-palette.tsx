"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { CommandItem } from "@/types/ui-contracts";
import { Modal } from "./modal";

export type CommandPaletteProps = {
  items: CommandItem[];
  /** État contrôlé ; omis, la palette gère son propre état. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSelect?: (item: CommandItem) => void;
  placeholder?: string;
  emptyMessage?: string;
  /** Active le raccourci Cmd+K / Ctrl+K. */
  enableShortcut?: boolean;
};

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function CommandPalette({
  items,
  open,
  onOpenChange,
  onSelect,
  placeholder = "Rechercher une commande…",
  emptyMessage = "Aucune commande trouvée.",
  enableShortcut = true,
}: CommandPaletteProps) {
  const router = useRouter();
  const listId = useId();
  const [internalOpen, setInternalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);

  const isOpen = open ?? internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (open === undefined) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [open, onOpenChange],
  );

  const filtered = useMemo(() => {
    const search = normalize(query.trim());
    if (!search) return items;

    return items.filter((item) =>
      [item.label, item.hint ?? "", ...(item.keywords ?? [])].some((entry) =>
        normalize(entry).includes(search),
      ),
    );
  }, [items, query]);

  useEffect(() => {
    if (!enableShortcut) return;

    function handleShortcut(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(!isOpen);
      }
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [enableShortcut, isOpen, setOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setActiveIndex(0);
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex((current) =>
      filtered.length === 0 ? -1 : Math.min(Math.max(current, 0), filtered.length - 1),
    );
  }, [filtered.length]);

  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, isOpen]);

  function selectItem(item: CommandItem) {
    if (item.run) item.run();
    else if (item.href) router.push(item.href);

    onSelect?.(item);
    setOpen(false);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (filtered.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(
        (current) => (current - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(filtered.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = filtered[activeIndex];
      if (item) selectItem(item);
    }
  }

  const activeOptionId =
    activeIndex >= 0 && filtered.length > 0
      ? `${listId}-option-${activeIndex}`
      : undefined;

  return (
    <Modal
      open={isOpen}
      onClose={() => setOpen(false)}
      hideCloseButton
      ariaLabel="Palette de commandes"
      size="lg"
      className="max-w-xl"
      contentClassName="p-0"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search
          aria-hidden="true"
          strokeWidth={1.5}
          className="size-4 shrink-0 text-muted"
        />
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          aria-label="Rechercher une commande"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleInputKeyDown}
          placeholder={placeholder}
          className="h-12 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-subtle focus-visible:outline-none"
        />
        <kbd className="hidden rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-subtle sm:inline">
          Échap
        </kbd>
      </div>

      <ul
        id={listId}
        role="listbox"
        aria-label="Commandes"
        className="max-h-[min(60vh,22rem)] overflow-y-auto p-2"
      >
        {filtered.length === 0 ? (
          <li
            role="presentation"
            className="px-4 py-8 text-center text-sm text-muted"
          >
            {emptyMessage}
          </li>
        ) : (
          filtered.map((item, index) => {
            const active = index === activeIndex;

            return (
              <li
                key={item.id}
                id={`${listId}-option-${index}`}
                ref={(node) => {
                  optionRefs.current[index] = node;
                }}
                role="option"
                aria-selected={active}
                onClick={() => selectItem(item)}
                onMouseMove={() => setActiveIndex(index)}
                className={[
                  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
                  active
                    ? "bg-accent-veil text-ink"
                    : "text-muted hover:text-ink",
                ].join(" ")}
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.hint ? (
                  <span className="shrink-0 text-[11px] text-subtle">
                    {item.hint}
                  </span>
                ) : null}
              </li>
            );
          })
        )}
      </ul>

      <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[11px] text-subtle">
        <span>Flèches : naviguer</span>
        <span>Entrée : exécuter</span>
      </div>
    </Modal>
  );
}
