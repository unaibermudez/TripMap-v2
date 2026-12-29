package com.unaibermudez.tripmap.identity;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.util.regex.Pattern;

/**
 * Texto de una línea que se ve tal como se escribió: con algún carácter que se vea y sin caracteres de
 * control, de formato (los bidireccionales reordenan el texto de alrededor) ni sustitutos sueltos, que
 * PostgreSQL no admite. No es un {@code @Pattern} porque la expresión no vale en JavaScript y acabaría
 * en el contrato OpenAPI. {@code null} se da por bueno.
 */
@Target({ElementType.FIELD, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = VisibleText.Validator.class)
@interface VisibleText {

    String message();

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    class Validator implements ConstraintValidator<VisibleText, String> {

        /** De los de formato solo se admiten los dos de unión: los usan los emojis y algunas escrituras. */
        private static final Pattern FORBIDDEN =
                Pattern.compile("[\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}[\\p{Cf}&&[^\\u200C\\u200D]]]");
        /** Letras y símbolos para Unicode que se ven vacíos: los rellenos de hangul y el braille sin puntos. */
        private static final String BLANK = "\\u115F\\u1160\\u3164\\uFFA0\\u2800";
        private static final Pattern VISIBLE =
                Pattern.compile("[\\p{L}\\p{N}\\p{P}\\p{S}&&[^" + BLANK + "]]");

        /**
         * Sin espacios alrededor, también los de no separación ({@code U+00A0}), que {@link String#strip} deja.
         * {@code null} se queda como está.
         */
        static String strip(String value) {
            if (value == null) {
                return null;
            }
            int start = 0;
            int end = value.length();
            while (start < end && isSpace(value.charAt(start))) {
                start++;
            }
            while (end > start && isSpace(value.charAt(end - 1))) {
                end--;
            }
            return value.substring(start, end);
        }

        private static boolean isSpace(char c) {
            return Character.isWhitespace(c) || Character.isSpaceChar(c);
        }

        @Override
        public boolean isValid(String value, ConstraintValidatorContext context) {
            return value == null || !FORBIDDEN.matcher(value).find() && VISIBLE.matcher(value).find();
        }
    }
}
