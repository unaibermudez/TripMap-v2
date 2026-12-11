output "public_ip" {
  description = "IP elástica de la instancia."
  value       = aws_eip.app.public_ip
}

output "dns_record" {
  description = "Registro DNS que hay que crear en el proveedor del dominio."
  value       = "${var.domain}  A  ${aws_eip.app.public_ip}"
}

output "instance_id" {
  description = "ID de la instancia, para Session Manager y la variable INSTANCE_ID de GitHub."
  value       = aws_instance.app.id
}

output "ecr_repository_url" {
  description = "URL del repositorio ECR de la imagen de la app."
  value       = aws_ecr_repository.app.repository_url
}

output "ecr_postgis_repository_url" {
  description = "URL del repositorio ECR de la imagen de PostGIS."
  value       = aws_ecr_repository.postgis.repository_url
}

output "photos_bucket" {
  description = "Bucket S3 de las fotos y de los ficheros de despliegue (variable PHOTOS_BUCKET de GitHub)."
  value       = aws_s3_bucket.photos.bucket
}

output "github_deploy_role_arn" {
  description = "ARN del rol que asume GitHub Actions (variable AWS_ROLE_ARN)."
  value       = aws_iam_role.github_deploy.arn
}
