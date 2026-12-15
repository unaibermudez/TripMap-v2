package com.unaibermudez.tripmap.trips;

/** La geometría de un viaje y el ETag que la identifica. */
public record GeometryView(TripGeometry featureCollection, String etag) {
}
