package com.unaibermudez.tripmap.media;

import com.drew.imaging.ImageMetadataReader;
import com.drew.imaging.ImageProcessingException;
import com.drew.lang.GeoLocation;
import com.drew.metadata.Metadata;
import com.drew.metadata.exif.ExifIFD0Directory;
import com.drew.metadata.exif.ExifSubIFDDirectory;
import com.drew.metadata.exif.GpsDirectory;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import org.springframework.stereotype.Component;

/**
 * De la foto original a lo que se guarda: JPEG derechos y sin ningún metadato
 * (se vuelven a codificar desde los píxeles), y aparte la fecha y la posición
 * que traía.
 */
@Component
class PhotoProcessor {

    static final int LARGE = 2048;
    static final int THUMB = 480;
    /** Las intermedias para pantallas pequeñas: nombre y lado mayor. */
    private static final Map<String, Integer> SIZES = Map.of("w800", 800, "w1200", 1200);
    private static final long MAX_PIXELS = 40_000_000;
    private static final Set<String> FORMATS = Set.of("jpeg", "png");

    record Processed(byte[] large, byte[] thumb, Map<String, byte[]> variants, int width, int height,
            LocalDateTime takenAt, Double lat, Double lng) {
    }

    /**
     * Una a la vez: descomprimida, una foto grande ocupa más de 100 MB y la
     * instancia tiene 2 GB para todo.
     */
    synchronized Processed process(byte[] original) {
        BufferedImage source = decode(original);
        Metadata metadata = metadata(original);
        BufferedImage large = upright(shrink(source, LARGE), orientation(metadata));
        ExifSubIFDDirectory exif = metadata.getFirstDirectoryOfType(ExifSubIFDDirectory.class);
        var taken = exif == null ? null : exif.getDateOriginal(java.util.TimeZone.getTimeZone(ZoneOffset.UTC));
        GpsDirectory gps = metadata.getFirstDirectoryOfType(GpsDirectory.class);
        GeoLocation location = gps == null ? null : gps.getGeoLocation();
        return new Processed(jpeg(large, false), jpeg(shrink(large, THUMB), false), variantsOf(large),
                large.getWidth(), large.getHeight(),
                taken == null ? null : LocalDateTime.ofInstant(taken.toInstant(), ZoneOffset.UTC),
                location == null ? null : location.getLatitude(), location == null ? null : location.getLongitude());
    }

    /** Las intermedias de una grande ya guardada, para las fotos que se subieron sin ellas. */
    synchronized Map<String, byte[]> variants(byte[] large) {
        return variantsOf(decode(large));
    }

    /** Solo las menores que la grande: una foto nunca se amplía ni se guarda dos veces igual. */
    private static Map<String, byte[]> variantsOf(BufferedImage large) {
        Map<String, byte[]> variants = new HashMap<>();
        SIZES.forEach((name, max) -> {
            if (Math.max(large.getWidth(), large.getHeight()) > max) {
                variants.put(name, jpeg(shrink(large, max), true));
            }
        });
        return variants;
    }

    /** Las dimensiones se miran antes de descomprimir: un PNG pequeño puede declarar gigas. */
    private static BufferedImage decode(byte[] original) {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(original))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                throw new InvalidPhotoException("Solo se admiten fotos JPEG o PNG.");
            }
            ImageReader reader = readers.next();
            try {
                if (!FORMATS.contains(reader.getFormatName().toLowerCase(java.util.Locale.ROOT))) {
                    throw new InvalidPhotoException("Solo se admiten fotos JPEG o PNG.");
                }
                reader.setInput(in);
                if ((long) reader.getWidth(0) * reader.getHeight(0) > MAX_PIXELS) {
                    throw new InvalidPhotoException("La foto pasa de 40 megapíxeles.");
                }
                return reader.read(0);
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            if (e instanceof InvalidPhotoException invalid) {
                throw invalid;
            }
            throw new InvalidPhotoException("La foto está dañada y no se puede leer.");
        }
    }

    private static Metadata metadata(byte[] original) {
        try {
            return ImageMetadataReader.readMetadata(new ByteArrayInputStream(original));
        } catch (ImageProcessingException | IOException e) {
            return new Metadata();
        }
    }

    private static int orientation(Metadata metadata) {
        ExifIFD0Directory directory = metadata.getFirstDirectoryOfType(ExifIFD0Directory.class);
        Integer value = directory == null ? null : directory.getInteger(ExifIFD0Directory.TAG_ORIENTATION);
        return value == null ? 1 : value;
    }

    /** Encoge a la mitad cada vez, que no deja dientes, hasta que el lado mayor quepa en {@code max}. */
    private static BufferedImage shrink(BufferedImage source, int max) {
        BufferedImage image = source;
        do {
            int longest = Math.max(image.getWidth(), image.getHeight());
            double scale = longest <= max ? 1 : Math.max((double) max / longest, 0.5);
            image = draw(image, Math.max(1, (int) Math.round(image.getWidth() * scale)),
                    Math.max(1, (int) Math.round(image.getHeight() * scale)),
                    AffineTransform.getScaleInstance(scale, scale));
        } while (Math.max(image.getWidth(), image.getHeight()) > max);
        return image;
    }

    /** Aplica la orientación EXIF (1 a 8), que se pierde al quitar los metadatos. */
    private static BufferedImage upright(BufferedImage image, int orientation) {
        int w = image.getWidth();
        int h = image.getHeight();
        AffineTransform turn = switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, w, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, w, h);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, h);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, h, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, h, w);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, w);
            default -> null;
        };
        if (turn == null) {
            return image;
        }
        return orientation >= 5 ? draw(image, h, w, turn) : draw(image, w, h, turn);
    }

    /** Sobre blanco y sin canal alfa: JPEG no lo tiene. */
    private static BufferedImage draw(BufferedImage source, int width, int height, AffineTransform transform) {
        BufferedImage target = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = target.createGraphics();
        graphics.setColor(Color.WHITE);
        graphics.fillRect(0, 0, width, height);
        graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        graphics.drawImage(source, transform, null);
        graphics.dispose();
        return target;
    }

    private static byte[] jpeg(BufferedImage image, boolean progressive) {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ImageOutputStream stream = ImageIO.createImageOutputStream(out)) {
            ImageWriteParam params = writer.getDefaultWriteParam();
            params.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            params.setCompressionQuality(0.82f);
            if (progressive) {
                params.setProgressiveMode(ImageWriteParam.MODE_DEFAULT);
            }
            writer.setOutput(stream);
            writer.write(null, new IIOImage(image, null, null), params);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }
}
