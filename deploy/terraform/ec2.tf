# AMI de Ubuntu 24.04 arm64 que publica Canonical en un parámetro público de SSM.
data "aws_ssm_parameter" "ubuntu_arm64" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id"
}

resource "aws_instance" "app" {
  ami                    = nonsensitive(data.aws_ssm_parameter.ubuntu_arm64.value)
  instance_type          = var.instance_type
  subnet_id              = sort(data.aws_subnets.default.ids)[0]
  vpc_security_group_ids = [aws_security_group.app.id]
  iam_instance_profile   = aws_iam_instance_profile.app.name

  user_data = file("${path.module}/user-data.sh")

  # Sin key_name: no hay SSH. Se entra por Session Manager.

  metadata_options {
    http_endpoint = "enabled"
    http_tokens   = "required"
    # 1 salto: los contenedores no alcanzan el IMDS, así que una app comprometida no puede pedir las credenciales del rol. La app no usa credenciales de AWS hasta M5; en M5 se revisa.
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = 20
    encrypted             = true
    delete_on_termination = true
  }

  tags = {
    Name = "tripmap"
  }

  lifecycle {
    # Una AMI nueva o un cambio del script de arranque no deben recrear la
    # instancia (y con ella la base de datos). Se recrea a propósito con
    # `terraform apply -replace=aws_instance.app`.
    ignore_changes = [ami, user_data]
  }
}

resource "aws_eip" "app" {
  domain   = "vpc"
  instance = aws_instance.app.id

  tags = {
    Name = "tripmap"
  }
}
