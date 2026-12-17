package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.drew.imaging.ImageMetadataReader;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class PhotoProcessorTest {

    private final PhotoProcessor processor = new PhotoProcessor();

    private static byte[] image(String format, int width, int height) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), format, out);
        return out.toByteArray();
    }

    /** Un JPEG con un APP1 EXIF mínimo que solo dice la orientación. */
    private static byte[] withOrientation(byte[] jpeg, int orientation) throws Exception {
        ByteBuffer tiff = ByteBuffer.allocate(26);
        tiff.put("MM".getBytes(StandardCharsets.US_ASCII)).putShort((short) 42).putInt(8)
                .putShort((short) 1).putShort((short) 0x0112).putShort((short) 3).putInt(1)
                .putShort((short) orientation).putShort((short) 0).putInt(0);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg, 0, 2);
        out.write(new byte[] { (byte) 0xFF, (byte) 0xE1, 0, 34 });
        out.write("Exif\0\0".getBytes(StandardCharsets.US_ASCII));
        out.write(tiff.array());
        out.write(jpeg, 2, jpeg.length - 2);
        return out.toByteArray();
    }

    @Test
    void shrinksToTheTwoSizes() throws Exception {
        var photo = processor.process(image("png", 5000, 2500));

        assertThat(photo.width()).isEqualTo(PhotoProcessor.LARGE);
        assertThat(photo.height()).isEqualTo(1024);
        var thumb = ImageIO.read(new ByteArrayInputStream(photo.thumb()));
        assertThat(thumb.getWidth()).isEqualTo(PhotoProcessor.THUMB);
        assertThat(thumb.getHeight()).isEqualTo(240);
    }

    @Test
    void turnsThePhotoUprightAndDropsAllMetadata() throws Exception {
        var photo = processor.process(withOrientation(image("jpg", 800, 400), 6));

        assertThat(photo.width()).isEqualTo(400);
        assertThat(photo.height()).isEqualTo(800);
        for (var directory : ImageMetadataReader.readMetadata(new ByteArrayInputStream(photo.large()))
                .getDirectories()) {
            assertThat(directory.getName()).doesNotContain("Exif").doesNotContain("GPS");
        }
    }

    @Test
    void rejectsWhatIsNotAPhoto() {
        assertThatThrownBy(() -> processor.process("<svg/>".getBytes(StandardCharsets.UTF_8)))
                .isInstanceOf(InvalidPhotoException.class);
        assertThatThrownBy(() -> processor.process(image("gif", 10, 10))).isInstanceOf(InvalidPhotoException.class);
    }
}
