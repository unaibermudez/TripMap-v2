package com.unaibermudez.tripmap.ingest;

import com.unaibermudez.tripmap.geocoding.ReverseGeocoder;
import com.unaibermudez.tripmap.geocoding.ReversePlace;
import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Service;

/**
 * Pone nombre y país a los grupos de {@link PhotoClusterer}. Bloquea: respeta el turno de 1 petición por
 * segundo a Nominatim, así que está pensado para un trabajo en segundo plano, no para una petición HTTP.
 */
@Service
public class PhotoGroupNamer {

    private final ReverseGeocoder geocoder;

    PhotoGroupNamer(ReverseGeocoder geocoder) {
        this.geocoder = geocoder;
    }

    /** Un elemento por grupo y en su orden; vacío si Nominatim no conoce el lugar. */
    public List<Optional<ReversePlace>> name(List<PhotoGroup> groups) {
        return groups.stream().map(group -> geocoder.reverse(group.lat(), group.lng())).toList();
    }
}
