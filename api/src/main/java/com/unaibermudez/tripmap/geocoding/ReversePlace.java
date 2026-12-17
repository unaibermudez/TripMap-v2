package com.unaibermudez.tripmap.geocoding;

/**
 * Lugar de un punto: nombre corto (ciudad, pueblo o lo más cercano) y código ISO 3166-1 alfa-2 en
 * mayúsculas, el formato de {@code country} de una parada. {@code country} es nulo si Nominatim no lo da.
 */
public record ReversePlace(String name, String country) {
}
