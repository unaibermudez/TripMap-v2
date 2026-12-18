data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "instance" {
  name               = "tripmap-instance"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

# Session Manager y Run Command.
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.instance.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

data "aws_iam_policy_document" "instance" {
  statement {
    sid       = "EcrLogin"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid = "EcrPull"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:BatchGetImage",
      "ecr:GetDownloadUrlForLayer",
    ]
    resources = [aws_ecr_repository.app.arn, aws_ecr_repository.postgis.arn]
  }

  statement {
    sid       = "PhotosList"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.photos.arn]
  }

  # El bucket también guarda deploy/ (compose.yml y scripts que la instancia
  # ejecuta como root): si la app se compromete, no debe poder reescribirlos.
  # Lectura en todo el bucket, escritura solo en photos/.
  statement {
    sid       = "BucketRead"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.photos.arn}/*"]
  }

  statement {
    sid       = "PhotosWrite"
    actions   = ["s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.photos.arn}/photos/*"]
  }

  # Métrica de las copias (deploy/backup/pg-dump.sh). PutMetricData no admite
  # recurso, así que se acota por espacio de nombres.
  statement {
    sid       = "BackupMetric"
    actions   = ["cloudwatch:PutMetricData"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "cloudwatch:namespace"
      values   = ["TripMap"]
    }
  }
}

resource "aws_iam_role_policy" "instance" {
  name   = "tripmap-instance"
  role   = aws_iam_role.instance.id
  policy = data.aws_iam_policy_document.instance.json
}

resource "aws_iam_instance_profile" "app" {
  name = "tripmap-instance"
  role = aws_iam_role.instance.name
}
