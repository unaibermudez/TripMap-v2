package com.unaibermudez.tripmap.media;

/** Dónde viven los ficheros de las fotos. Las claves empiezan por {@code photos/}. */
interface PhotoStorage {

    void put(String key, byte[] jpeg);

    byte[] get(String key);

    boolean exists(String key);

    void delete(String key);
}
