/** Con qué nombre se firma un viaje público; los dos campos son nulos a la vez si no se puede enseñar. */
export function authorName({ authorDisplayName, authorUsername }: { authorDisplayName?: string | null; authorUsername?: string | null }): string | undefined {
  return authorDisplayName?.trim() || authorUsername?.trim() || undefined;
}

export interface Author {
  name: string;
  /** Sin él no hay perfil al que enlazar. */
  username: string | undefined;
}

export function authorOf(trip: { authorDisplayName?: string | null; authorUsername?: string | null }): Author | undefined {
  const name = authorName(trip);
  return name === undefined ? undefined : { name, username: trip.authorUsername?.trim() || undefined };
}

/** Las iniciales de las dos primeras palabras, para el círculo que acompaña al nombre. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => word !== '')
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toLocaleUpperCase('es') ?? '')
    .join('');
}
