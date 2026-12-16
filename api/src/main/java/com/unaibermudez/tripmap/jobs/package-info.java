/**
 * Cola de trabajos en segundo plano sobre una tabla de Postgres. Quien tiene
 * trabajo que dejar para luego lo encola con {@code JobQueue} y aporta un
 * {@code JobHandler} para su tipo; este módulo no conoce a ninguno.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Trabajos")
package com.unaibermudez.tripmap.jobs;
