import { z } from "zod";
import type { Paged } from "../client/types.js";

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export const pagingInput = {
  page: z.number().int().min(1).default(1).describe("Page number, starting at 1."),
  page_size: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE)
    .describe(`Items per page (max ${MAX_PAGE_SIZE}).`),
};

export interface PageSummary<T> {
  page: number;
  total_pages: number;
  total_items: number;
  next_page: number | null;
  items: T[];
}

export function summarisePage<TIn, TOut>(paged: Paged<TIn>, shape: (item: TIn) => TOut): PageSummary<TOut> {
  return {
    page: paged.PageNumber,
    total_pages: paged.TotalPages,
    total_items: paged.TotalRows,
    next_page: paged.PageNumber < paged.TotalPages ? paged.PageNumber + 1 : null,
    items: paged.Result.map(shape),
  };
}

/** Pages a list that the server returned whole. */
export function pageLocally<TIn, TOut>(
  all: TIn[],
  page: number,
  pageSize: number,
  shape: (item: TIn) => TOut,
): PageSummary<TOut> {
  const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
  return {
    page,
    total_pages: totalPages,
    total_items: all.length,
    next_page: page < totalPages ? page + 1 : null,
    items: all.slice((page - 1) * pageSize, page * pageSize).map(shape),
  };
}
