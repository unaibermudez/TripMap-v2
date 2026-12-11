variable "region" {
  description = "Región de AWS. París (eu-west-3) no exige activación previa y tiene t4g; Madrid (eu-south-2) sería más cercana pero es una región opcional."
  type        = string
  default     = "eu-west-3"
}

variable "instance_type" {
  description = "Tipo de instancia. Tiene que ser arm64 (Graviton)."
  type        = string
  default     = "t4g.small"
}

variable "domain" {
  description = "Dominio completo de la aplicación, por ejemplo tripmap.example.com."
  type        = string
}

variable "github_repo" {
  description = "Repositorio de GitHub (propietario/nombre) que puede desplegar."
  type        = string
  default     = "unaibermudez/TripMap-v2"
}

variable "create_github_oidc_provider" {
  description = "Crear el proveedor OIDC de GitHub. Solo puede haber uno por cuenta: pon false si otro proyecto de la cuenta ya lo creó."
  type        = bool
  default     = true
}

variable "budget_limit_usd" {
  description = "Límite mensual en dólares de la alerta de presupuesto."
  type        = number
  default     = 20
}

variable "budget_email" {
  description = "Correo que recibe los avisos de presupuesto."
  type        = string
}
