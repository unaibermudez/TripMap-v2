/** Una foto de Wikimedia Commons usada en un itinerario del catálogo. */
export interface PhotoCredit {
  /** El de `/media/<id>/large`. */
  id: string;
  /** Id legible y nombre de la parada. */
  stop: string;
  place: string;
  /** Qué se ve, sin punto final. */
  description: string;
  /** Título del fichero en Commons, sin `File:`. */
  title: string;
  author: string;
  license: string;
  /** Nulo si es de dominio público y Commons no enlaza una licencia. */
  licenseUrl: string | null;
  source: string;
  width: number;
  height: number;
  focus?: string;
}

export interface TripCredits {
  trip: string;
  title: string;
  photos: PhotoCredit[];
}

/** El pie de la foto en el viaje: «Descripción. Foto: Autor, Licencia». */
export function photoCaption({ description, author, license }: Pick<PhotoCredit, 'description' | 'author' | 'license'>): string {
  return `${description}. Foto: ${author}, ${license}`;
}
