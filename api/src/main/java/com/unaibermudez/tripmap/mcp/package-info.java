/**
 * El servidor MCP (ADR 0011): {@code /mcp} y sus herramientas. Llega a los viajes y a sus enlaces solo por
 * la fachada pública de {@code trips} y la de {@code sharing}, que nunca pasan de los de la propia cuenta, y
 * busca lugares con {@code geocoding}. Las conexiones, los tokens y la cadena de seguridad son de {@code identity}. Apagado, no se crea nada de aquí.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Asistentes")
package com.unaibermudez.tripmap.mcp;
