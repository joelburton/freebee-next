"use client";

import { useState } from "react";

const PAGE_SIZE = 48;

function isPangram(word) {
  return new Set(word).size === 7;
}

export default function WordList({ found, all, bonusSet, wordColors }) {
  const [page, setPage] = useState(0);

  const foundSet = new Set(found);
  // In reveal mode, fold in any words the player found that aren't in the
  // scoring/reveal list, so their bonus marker stays visible.
  const display = all ? Array.from(new Set([...all, ...found])) : found;

  if (display.length === 0) {
    return <p className="WordList-empty">No words yet</p>;
  }

  const sorted = [...display].sort();
  const totalPages = Math.ceil(sorted.length / PAGE_SIZE);
  const safePage = Math.min(page, totalPages - 1);
  const slice = sorted.slice(
    safePage * PAGE_SIZE,
    (safePage + 1) * PAGE_SIZE,
  );

  return (
    <div className="WordList-wrapper">
      <ul className="WordList">
        {slice.map((word) => {
          const classes = [];
          if (isPangram(word)) classes.push("WordList-pangram");
          if (!foundSet.has(word)) classes.push("WordList-unfound");
          const isBonus = !!(bonusSet && bonusSet.has(word));
          // Multi: color found words by the player who found them. Unfound
          // (reveal-mode) words have no entry in wordColors.
          const color = wordColors ? wordColors[word] : undefined;
          return (
            <li
              key={word}
              className={classes.join(" ") || undefined}
              style={color ? { color } : undefined}
            >
              {word}
              {isBonus && (
                <span className="WordList-bonus" aria-label="bonus" />
              )}
            </li>
          );
        })}
      </ul>
      {totalPages > 1 && (
        <div className="WordList-nav">
          <button
            type="button"
            className="WordList-nav-button"
            onClick={() => setPage(safePage - 1)}
            disabled={safePage === 0}
            aria-label="Previous page"
          >
            ‹
          </button>
          <span className="WordList-nav-page">
            {safePage + 1} / {totalPages}
          </span>
          <button
            type="button"
            className="WordList-nav-button"
            onClick={() => setPage(safePage + 1)}
            disabled={safePage >= totalPages - 1}
            aria-label="Next page"
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}
