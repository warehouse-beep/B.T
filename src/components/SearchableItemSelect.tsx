import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import type { ItemCatalog } from '../types/domain';

interface SearchableItemSelectProps {
  items: ItemCatalog[];
  value: string;
  onChange: (itemId: string) => void;
  placeholder?: string;
  emptyMessage?: string;
  required?: boolean;
  id?: string;
  className?: string;
}

export const SearchableItemSelect: React.FC<SearchableItemSelectProps> = ({
  items,
  value,
  onChange,
  placeholder = 'ابحث باسم الصنف أو الكود...',
  emptyMessage = 'لا توجد أصناف مطابقة للبحث.',
  required = false,
  id,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === value) || null,
    [items, value]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, open]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (item: ItemCatalog) => {
    onChange(item.id);
    setOpen(false);
    setQuery('');
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('');
    setQuery('');
    setOpen(true);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredItems.length === 0 ? 0 : (prev + 1) % filteredItems.length
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredItems.length === 0 ? 0 : (prev - 1 + filteredItems.length) % filteredItems.length
      );
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      const target = filteredItems[highlightedIndex];
      if (target) {
        handleSelect(target);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
      inputRef.current?.blur();
    }
  };

  const displayValue = open
    ? query
    : selectedItem
    ? `${selectedItem.name} (${selectedItem.sku})`
    : query;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Hidden input keeps native HTML required validation accurate */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      )}

      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute right-3 h-4 w-4 text-slate-400" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          value={displayValue}
          disabled={items.length === 0}
          placeholder={items.length === 0 ? 'أضف صنفاً أولاً' : placeholder}
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white pr-9 pl-16 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none disabled:bg-slate-50 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-teal-400 dark:disabled:bg-slate-900"
        />

        <div className="absolute left-2 flex items-center gap-0.5">
          {(selectedItem || query) && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="مسح الاختيار والبحث"
              className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={items.length === 0}
            onClick={() => {
              setOpen((prev) => {
                const next = !prev;
                if (next) {
                  setQuery('');
                  window.setTimeout(() => inputRef.current?.focus(), 0);
                }
                return next;
              });
            }}
            aria-label="عرض قائمة الأصناف"
            className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && (
        <ul
          role="listbox"
          className="absolute z-40 mt-1.5 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          {filteredItems.length === 0 ? (
            <li className="px-3.5 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
              {emptyMessage}
            </li>
          ) : (
            filteredItems.map((item, idx) => {
              const isSelected = item.id === value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <li key={item.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(item)}
                    className={`flex min-h-[42px] w-full items-center justify-between gap-3 px-3.5 py-2 text-right text-sm transition-colors ${
                      isHighlighted
                        ? 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-500/15 dark:text-teal-300'
                        : isSelected
                        ? 'bg-slate-50 font-semibold text-slate-900 dark:bg-slate-800/60 dark:text-white'
                        : 'text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{item.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{item.sku}</span>
                        {item.category && (
                          <>
                            <span className="mx-1.5">·</span>
                            <span>{item.category}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                      {item.unit}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
};
