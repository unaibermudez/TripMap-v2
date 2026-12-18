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

variable "github_repo_immutable" {
  description = "Repositorio con sus ids (propietario@id/nombre@id), como lo pone GitHub en el sub del token OIDC. Sale de `gh api repos/<repo>/actions/oidc/customization/sub`."
  type        = string
  default     = "unaibermudez@81079750/TripMap-v2@1492680840"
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

variable "alerts_email" {
  description = "Correo que recibe los avisos de las copias de seguridad (SNS). Vacío: se usa budget_email. Hay que confirmar la suscripción desde el correo."
  type        = string
  default     = ""
}

variable "offsite_backup_alarm_enabled" {
  description = "Crear la alarma de la copia externa (B2). Déjala en false hasta que exista /opt/tripmap/restic.env: sin copia externa no llegan datos y saltaría siempre."
  type        = bool
  default     = false
}
