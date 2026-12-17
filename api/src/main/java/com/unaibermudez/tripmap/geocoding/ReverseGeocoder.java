package com.unaibermudez.tripmap.geocoding;

import com.unaibermudez.tripmap.geocoding.nominatim.NominatimClient;
import com.unaibermudez.tripmap.geocoding.nominatim.ReverseGeocodeCache;
import java.util.Optional;
import org.springframework.stereotype.Service;

/**
 * Nombre y país de un punto. Redondea a una celda de 0,001 grados, mira la caché y solo si falla pide a
 * Nominatim, por el mismo turno de 1 petición por segundo que la búsqueda. Se pregunta por el centro de
 * la celda y no por el punto exacto, para que el resultado de la celda no dependa de qué foto llegó primero.
 * Si Nominatim falla lanza {@link GeocodingUnavailableException} y no guarda nada.
 */
@Service
public class ReverseGeocoder {

    static final double CELLS_PER_DEGREE = 1000;

    private final ReverseGeocodeCache cache;
    private final NominatimClient nominatim;

    ReverseGeocoder(ReverseGeocodeCache cache, NominatimClient nominatim) {
        this.cache = cache;
        this.nominatim = nominatim;
    }

    public Optional<ReversePlace> reverse(double lat, double lng) {
        if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) {
            throw new IllegalArgumentException("Coordenadas fuera de rango: " + lat + ", " + lng);
        }
        int latCell = (int) Math.round(lat * CELLS_PER_DEGREE);
        int lngCell = (int) Math.round(lng * CELLS_PER_DEGREE);
        return cache.find(latCell, lngCell).map(ReverseGeocodeCache.Entry::place).orElseGet(() -> {
            Optional<ReversePlace> place = nominatim.reverse(latCell / CELLS_PER_DEGREE, lngCell / CELLS_PER_DEGREE);
            cache.put(latCell, lngCell, place);
            return place;
        });
    }
}
