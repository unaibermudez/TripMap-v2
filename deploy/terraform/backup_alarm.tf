# Aviso de copias que no llegan («dead man's switch»): pg-dump.sh publica la
# métrica TripMap/BackupSucceeded tras cada copia buena y la alarma salta si no
# hay dato en 26 h. Un fallo del volcado, del timer, de la instancia o del propio
# envío se ve igual: falta el dato.
locals {
  alerts_email = var.alerts_email != "" ? var.alerts_email : var.budget_email

  backup_alarms = merge(
    { local = "volcado local" },
    var.offsite_backup_alarm_enabled ? { offsite = "copia externa (B2)" } : {},
  )
}

resource "aws_sns_topic" "alerts" {
  name = "tripmap-alerts"
}

# Al contrario que el presupuesto, el correo manda un enlace de confirmación.
resource "aws_sns_topic_subscription" "alerts_email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = local.alerts_email
}

# Periodo de 1 h y 26 periodos (límite de CloudWatch: periodo x periodos <= 7 días
# con periodo >= 1 h). Salta solo si las 26 horas seguidas quedan sin dato.
resource "aws_cloudwatch_metric_alarm" "backup" {
  for_each = local.backup_alarms

  alarm_name          = "tripmap-backup-${each.key}-missing"
  alarm_description   = "No hay ${each.value} correcto de TripMap en las últimas 26 h. Revisa `systemctl status tripmap-backup` en la instancia."
  namespace           = "TripMap"
  metric_name         = "BackupSucceeded"
  dimensions          = { Kind = each.key }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 26
  datapoints_to_alarm = 26
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
