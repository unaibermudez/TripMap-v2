package com.unaibermudez.tripmap.routing;

/** OSRM no ha contestado algo útil. Merece la pena reintentarlo más tarde. */
public class RoutingUnavailableException extends RuntimeException {

    RoutingUnavailableException(String message) {
        super(message);
    }
}
