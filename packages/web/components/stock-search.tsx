'use client'

import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react'
import { useRouter } from 'next/navigation'
import { Search } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import type {
  HongKongStockSearchItem,
  HongKongStockSearchResponse,
} from "@/lib/types";
import { shouldSearchHongKongStocks } from "@/lib/hk-stock-search";
import { cn } from "@/lib/utils";

const SEARCH_DEBOUNCE_MS = 250;

type StockSearchProps = {
  className?: string;
  inputGroupClassName?: string;
  showFeedback?: boolean;
};

export function StockSearch({
  className,
  inputGroupClassName,
  showFeedback = true,
}: StockSearchProps) {
  const router = useRouter();
  const inputId = useId();
  const popoverId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputGroupRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<HongKongStockSearchItem[]>([]);
  const [status, setStatus] = useState<
    "idle" | "loading" | "success" | "error"
  >("idle");
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [highlightedCode, setHighlightedCode] = useState<string | null>(null);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [popoverWidth, setPopoverWidth] = useState<number | null>(null);
  const [, startTransition] = useTransition();

  const trimmedQuery = query.trim();
  const canSearch = shouldSearchHongKongStocks(trimmedQuery);
  const highlightedItem = useMemo(
    () =>
      items.find((item) => item.code === highlightedCode) ?? items[0] ?? null,
    [highlightedCode, items],
  );
  const activeDescendantId = highlightedItem
    ? getStockOptionId(popoverId, highlightedItem.code)
    : undefined;
  const isPopoverOpen = isInputFocused && Boolean(trimmedQuery);

  const navigateToCode = (code: string) => {
    router.push(`/stock?code=${encodeURIComponent(code)}`);
  };

  const closeSuggestions = () => {
    setIsInputFocused(false);
    inputRef.current?.blur();
  };

  const loadSuggestions = useEffectEvent(
    async (nextQuery: string, signal: AbortSignal) => {
      try {
        const response = await fetch(
          `/api/stock/search?q=${encodeURIComponent(nextQuery)}`,
          {
            signal,
            cache: "no-store",
          },
        );

        const payload = (await response.json()) as
          | HongKongStockSearchResponse
          | { error?: string };

        if (!response.ok || !("items" in payload)) {
          throw new Error(
            "error" in payload && payload.error
              ? payload.error
              : "暂时无法搜索港股列表。",
          );
        }

        if (signal.aborted) {
          return;
        }

        startTransition(() => {
          setItems(payload.items);
          setHighlightedCode(payload.items[0]?.code ?? null);
          setStatus("success");
          setFeedbackMessage("");
        });
      } catch (error) {
        if (signal.aborted) {
          return;
        }

        startTransition(() => {
          setItems([]);
          setHighlightedCode(null);
          setStatus("error");
          setFeedbackMessage(
            error instanceof Error ? error.message : "暂时无法搜索港股列表。",
          );
        });
      }
    },
  );

  useEffect(() => {
    const node = inputGroupRef.current;
    if (!node) {
      return;
    }

    const updateWidth = () => {
      const nextWidth = node.getBoundingClientRect().width;
      setPopoverWidth((currentWidth) =>
        currentWidth === nextWidth ? currentWidth : nextWidth,
      );
    };

    updateWidth();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const resizeObserver = new ResizeObserver(() => {
      updateWidth();
    });

    resizeObserver.observe(node);

    return () => {
      resizeObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!trimmedQuery) {
      startTransition(() => {
        setItems([]);
        setHighlightedCode(null);
        setStatus("idle");
        setFeedbackMessage("");
      });
      return;
    }

    if (!canSearch) {
      startTransition(() => {
        setItems([]);
        setHighlightedCode(null);
        setStatus("idle");
        setFeedbackMessage("");
      });
      return;
    }

    startTransition(() => {
      setItems([]);
      setHighlightedCode(null);
      setStatus("loading");
      setFeedbackMessage("");
    });

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      void loadSuggestions(trimmedQuery, controller.signal);
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [canSearch, trimmedQuery, startTransition]);

  const handleSelectItem = (item: HongKongStockSearchItem) => {
    closeSuggestions();
    navigateToCode(item.code);
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      if (!items.length) {
        return;
      }

      event.preventDefault();
      moveHighlightedItem(1, items, highlightedCode, setHighlightedCode);
      return;
    }

    if (event.key === "ArrowUp") {
      if (!items.length) {
        return;
      }

      event.preventDefault();
      moveHighlightedItem(-1, items, highlightedCode, setHighlightedCode);
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      closeSuggestions();
    }
  };

  const emptyMessage = getEmptyMessage({
    query: trimmedQuery,
    status,
    feedbackMessage,
  });

  return (
    <div className={cn("w-full", className)}>
      <Popover open={isPopoverOpen}>
        <div className="flex-1">
          <PopoverAnchor asChild>
            <div ref={inputGroupRef} className="w-full">
              <InputGroup
                className={cn(
                  "h-12 [&_[data-slot=input-group-control]]:text-base",
                  inputGroupClassName,
                )}
              >
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
                <InputGroupInput
                  ref={inputRef}
                  id={inputId}
                  type="search"
                  role="combobox"
                  value={query}
                  placeholder="输入港股代码或名称，如：00700 或 腾讯控股"
                  aria-autocomplete="list"
                  aria-controls={popoverId}
                  aria-expanded={isPopoverOpen}
                  aria-activedescendant={activeDescendantId}
                  onChange={(event) => {
                    setQuery(event.target.value);
                  }}
                  onFocus={() => {
                    setIsInputFocused(true);
                  }}
                  onBlur={() => {
                    setIsInputFocused(false);
                  }}
                  onKeyDown={handleInputKeyDown}
                />
              </InputGroup>
            </div>
          </PopoverAnchor>
          <PopoverContent
            id={popoverId}
            align="start"
            sideOffset={8}
            style={popoverWidth ? { width: `${popoverWidth}px` } : undefined}
            className="max-h-80 max-w-none gap-1 overflow-y-auto p-1 text-left"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
            }}
          >
            {items.length > 0 && status !== "loading" ? (
              <ul
                role="listbox"
                aria-label="港股搜索建议"
                className="flex flex-col"
              >
                {items.map((item) => {
                  const isHighlighted = item.code === highlightedItem?.code;

                  return (
                    <li key={item.code} role="presentation">
                      <button
                        type="button"
                        id={getStockOptionId(popoverId, item.code)}
                        role="option"
                        tabIndex={-1}
                        aria-selected={isHighlighted}
                        className={cn(
                          "flex w-full min-w-0 flex-col items-start rounded-sm px-3 py-2 text-left transition-colors outline-none",
                          isHighlighted
                            ? "bg-accent text-accent-foreground"
                            : "hover:bg-accent hover:text-accent-foreground",
                        )}
                        onMouseDown={(event) => {
                          event.preventDefault();
                        }}
                        onMouseEnter={() => {
                          setHighlightedCode(item.code);
                        }}
                        onClick={() => {
                          handleSelectItem(item);
                        }}
                      >
                        <span className="font-medium">{item.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {item.code}
                          {item.industry ? ` · ${item.industry}` : ""}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div
                role="status"
                aria-live="polite"
                className="px-3 py-2 text-sm text-muted-foreground"
              >
                {emptyMessage}
              </div>
            )}
          </PopoverContent>
        </div>
      </Popover>
      {showFeedback && status === "error" && feedbackMessage ? (
        <p className="mt-3 text-sm text-destructive">{feedbackMessage}</p>
      ) : null}
    </div>
  );
}

function getEmptyMessage({
  query,
  status,
  feedbackMessage,
}: {
  query: string
  status: 'idle' | 'loading' | 'success' | 'error'
  feedbackMessage: string
}) {
  if (!query) {
    return '输入 5 位港股代码或名称开始搜索。'
  }

  if (!shouldSearchHongKongStocks(query)) {
    return '请输入 5 位港股代码或至少 2 个字的股票名称。'
  }

  if (status === 'loading') {
    return '正在搜索港股...'
  }

  if (status === 'error') {
    return feedbackMessage || '暂时无法搜索港股列表。'
  }

  return '未找到匹配港股。'
}

function moveHighlightedItem(
  direction: 1 | -1,
  items: HongKongStockSearchItem[],
  highlightedCode: string | null,
  setHighlightedCode: (code: string | null) => void,
) {
  const currentIndex = highlightedCode
    ? items.findIndex((item) => item.code === highlightedCode)
    : -1
  const nextIndex =
    currentIndex === -1
      ? direction === 1
        ? 0
        : items.length - 1
      : (currentIndex + direction + items.length) % items.length

  setHighlightedCode(items[nextIndex]?.code ?? null)
}

function getStockOptionId(popoverId: string, code: string) {
  return `${popoverId}-${code}`
}
