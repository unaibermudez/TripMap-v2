package com.unaibermudez.tripmap.media;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.io.IOException;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@Tag(name = "photos", description = "Las fotos de un viaje")
class PhotoController {

    private final PhotoService service;

    PhotoController(PhotoService service) {
        this.service = service;
    }

    @PostMapping(value = "/api/v1/trips/{id}/photos", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "uploadPhoto", summary = "Sube una foto a un viaje",
            description = "JPEG o PNG, hasta 15 MB y 40 megapíxeles. Se guarda enderezada y sin metadatos.")
    PhotoService.UploadedPhoto upload(@PathVariable UUID id, @RequestPart("file") MultipartFile file)
            throws IOException {
        return service.upload(id, file.getBytes());
    }
}
