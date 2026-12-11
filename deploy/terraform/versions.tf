terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # El resto (bucket, key, region) va en backend.hcl; ver backend.hcl.example.
  backend "s3" {
    use_lockfile = true
    encrypt      = true
  }
}

provider "aws" {
  region = var.region

  # La cuenta se comparte con otro proyecto: todo lo nuestro lleva la etiqueta.
  default_tags {
    tags = {
      Project   = "tripmap"
      ManagedBy = "terraform"
    }
  }
}
