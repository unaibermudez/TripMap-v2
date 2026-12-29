package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.AccountDataContributor;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Los destacados del perfil en la exportación de la cuenta. Al borrarla caen por las FK. */
@Component
class HighlightsAccountData implements AccountDataContributor {

    private final ProfileHighlights highlights;

    HighlightsAccountData(ProfileHighlights highlights) {
        this.highlights = highlights;
    }

    @Override
    public String section() {
        return "highlights";
    }

    @Override
    public Object export(UUID userId) {
        return highlights.stored(userId);
    }
}
