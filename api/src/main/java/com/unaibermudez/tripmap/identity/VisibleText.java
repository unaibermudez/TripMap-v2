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
 * Texto de una línea que se ve tal como se escribió: con algún carácter visible y sin caracteres de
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
        private static final Pattern VISIBLE = Pattern.compile("[\\p{L}\\p{N}\\p{P}\\p{S}]");

        @Override
        public boolean isValid(String value, ConstraintValidatorContext context) {
            return value == null || !FORBIDDEN.matcher(value).find() && VISIBLE.matcher(value).find();
        }
    }
}
