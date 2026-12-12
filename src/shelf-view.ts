/** Page books, albums and the optional article directory in shelf order.
 * The SDK and the CLI's --full mode retain the original sync payload. */
import { DEFAULT_SHELF_COUNT, MAX_SHELF_COUNT } from "./api/operation-spec.js";

export { DEFAULT_SHELF_COUNT, MAX_SHELF_COUNT };

interface RawBook {
  bookId?: unknown;
  title?: unknown;
  author?: unknown;
  translator?: unknown;
  category?: unknown;
  format?: unknown;
  finishReading?: unknown;
  finished?: unknown;
  deepLink?: unknown;
  secret?: unknown;
  isTop?: unknown;
  [key: string]: unknown;
}

interface RawAlbum {
  albumInfo?: {
    albumId?: unknown;
    name?: unknown;
    authorName?: unknown;
    trackCount?: unknown;
    finishStatus?: unknown;
  };
  albumInfoExtra?: { secret?: unknown; isTop?: unknown };
}

interface RawProgress {
  bookId?: unknown;
  progress?: unknown;
  readingTime?: unknown;
  updateTime?: unknown;
  [key: string]: unknown;
}

export interface ShelfBookView {
  bookId: string;
  title?: string;
  author?: string;
  translator?: string;
  category?: string;
  format?: string;
  finished?: boolean;
  deepLink?: string;
  secret?: boolean;
  isTop?: boolean;
  /** Percent read, when the account has opened the book. */
  progress?: number;
  /** Seconds spent reading, when the account has opened the book. */
  readingTime?: number;
}

export interface ShelfAlbumView {
  albumId: string;
  name?: string;
  authorName?: string;
  trackCount?: number;
  finishStatus?: string;
  secret?: boolean;
  isTop?: boolean;
}

export interface ShelfView {
  /** Electronic/imported books only, matching the upstream `bookCount`. */
  bookCount: number;
  albumCount: number;
  /** books + albums + the article-collection entry when present. */
  totalCount: number;
  publicCount: number;
  privateCount: number;
  /** Number of shelf entries in this page. */
  returnedCount: number;
  offset: number;
  /** Absent when the last shelf entry has been returned — its presence is the "call again" signal. */
  nextOffset?: number;
  books: ShelfBookView[];
  albums: ShelfAlbumView[];
  /** The article-collection directory is one private visible shelf entry. */
  mp?: true;
  note: string;
}

const text = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const numeric = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** WeRead uses 0/1 ints for booleans here. */
const bool = (value: unknown): boolean | undefined => {
  if (typeof value === "boolean") return value;
  if (value === 1) return true;
  if (value === 0) return false;
  return undefined;
};

const nonNegativeInt = (value: unknown, fallback: number): number => {
  const parsed = numeric(value);
  return parsed !== undefined && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
};

/**
 * Narrow a raw `/shelf/sync` body to the fields a listing needs, joining reading progress onto each
 * book and returning one page.
 */
export function shelfView(raw: unknown, options: { count?: unknown; offset?: unknown } = {}): ShelfView {
  const body = (raw ?? {}) as {
    books?: unknown;
    albums?: unknown;
    mp?: unknown;
    bookProgress?: unknown;
    bookCount?: unknown;
  };
  const books = Array.isArray(body.books) ? (body.books as RawBook[]) : [];
  const rawAlbums = Array.isArray(body.albums) ? (body.albums as RawAlbum[]) : [];
  const hasMp =
    body.mp !== null && typeof body.mp === "object" && !Array.isArray(body.mp) && Object.keys(body.mp).length > 0;

  const totalCount = books.length + rawAlbums.length + Number(hasMp);
  const count = Math.min(Math.max(nonNegativeInt(options.count, DEFAULT_SHELF_COUNT), 1), MAX_SHELF_COUNT);
  const offset = Math.min(nonNegativeInt(options.offset, 0), totalCount);
  const end = Math.min(offset + count, totalCount);

  // Privacy totals describe the whole shelf, including entries outside this page.
  let publicCount = 0;
  let privateCount = Number(hasMp);
  const countPrivacy = (secret: unknown) => {
    const value = bool(secret);
    if (value === true) privateCount++;
    if (value === false) publicCount++;
  };
  for (const book of books) countPrivacy(book.secret);
  for (const album of rawAlbums) countPrivacy(album.albumInfoExtra?.secret);

  const pageBooks = books.slice(offset, end);
  const pageAlbums = rawAlbums.slice(Math.max(0, offset - books.length), Math.max(0, end - books.length));
  const albums: ShelfAlbumView[] = pageAlbums.map(({ albumInfo = {}, albumInfoExtra = {} }) => ({
    albumId: text(albumInfo.albumId) ?? "",
    ...(text(albumInfo.name) ? { name: text(albumInfo.name) as string } : {}),
    ...(text(albumInfo.authorName) ? { authorName: text(albumInfo.authorName) as string } : {}),
    ...(numeric(albumInfo.trackCount) !== undefined ? { trackCount: numeric(albumInfo.trackCount) as number } : {}),
    ...(text(albumInfo.finishStatus) ? { finishStatus: text(albumInfo.finishStatus) as string } : {}),
    ...(bool(albumInfoExtra.secret) !== undefined ? { secret: bool(albumInfoExtra.secret) as boolean } : {}),
    ...(bool(albumInfoExtra.isTop) !== undefined ? { isTop: bool(albumInfoExtra.isTop) as boolean } : {}),
  }));
  // Keep only progress for this page. The last record for each book wins.
  const progressById = new Map<string, RawProgress | undefined>();
  for (const book of pageBooks) progressById.set(text(book.bookId) ?? "", undefined);
  if (pageBooks.length && Array.isArray(body.bookProgress)) {
    for (const entry of body.bookProgress as RawProgress[]) {
      const id = text(entry?.bookId);
      if (id && progressById.has(id)) progressById.set(id, entry);
    }
  }

  const project = (book: RawBook): ShelfBookView => {
    const bookId = text(book.bookId) ?? "";
    const progress = progressById.get(bookId);
    const finished = bool(book.finishReading) ?? bool(book.finished);
    // Omit rather than emit nulls: on a large shelf an absent-but-present key costs more than it says.
    return {
      bookId,
      ...(text(book.title) ? { title: text(book.title) as string } : {}),
      ...(text(book.author) ? { author: text(book.author) as string } : {}),
      ...(text(book.translator) ? { translator: text(book.translator) as string } : {}),
      ...(text(book.category) ? { category: text(book.category) as string } : {}),
      ...(text(book.format) ? { format: text(book.format) as string } : {}),
      ...(finished !== undefined ? { finished } : {}),
      ...(text(book.deepLink) ? { deepLink: text(book.deepLink) as string } : {}),
      ...(bool(book.secret) !== undefined ? { secret: bool(book.secret) as boolean } : {}),
      ...(bool(book.isTop) !== undefined ? { isTop: bool(book.isTop) as boolean } : {}),
      ...(numeric(progress?.progress) !== undefined ? { progress: numeric(progress?.progress) as number } : {}),
      ...(numeric(progress?.readingTime) !== undefined
        ? { readingTime: numeric(progress?.readingTime) as number }
        : {}),
    };
  };

  const more = end < totalCount;
  return {
    bookCount: numeric(body.bookCount) ?? books.length,
    albumCount: rawAlbums.length,
    totalCount,
    publicCount,
    privateCount,
    returnedCount: end - offset,
    offset,
    ...(more ? { nextOffset: end } : {}),
    books: pageBooks.map(project),
    albums,
    ...(hasMp && !more && offset < end ? { mp: true as const } : {}),
    note:
      offset === end
        ? `Showing 0 of ${totalCount} shelf entries.`
        : more
          ? `Showing ${offset + 1}-${end} of ${totalCount} shelf entries. Call again with offset=${end} for the rest.`
          : `Showing ${offset + 1}-${end} of ${totalCount} shelf entries.`,
  };
}
