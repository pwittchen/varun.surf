package com.github.pwittchen.varun.data.spots;

import com.github.pwittchen.varun.model.spot.Spot;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

/**
 * The readable addresses of the spots: {@code Kuźnica} is served at {@code /spot/kuznica}.
 */
public final class SpotSlugs {

    /** Letters that carry no separable accent, so decomposing them leaves them as they are */
    private static final Map<String, String> UNDECOMPOSABLE = Map.of(
            "ł", "l", "ø", "o", "đ", "d", "ħ", "h", "ı", "i",
            "ß", "ss", "æ", "ae", "œ", "oe", "þ", "th", "ð", "d"
    );

    private SpotSlugs() {
    }

    /**
     * Lowercase ASCII letters and digits, with a single hyphen for everything else.
     */
    public static String slugify(String name) {
        String slug = name.toLowerCase(Locale.ROOT);
        for (Map.Entry<String, String> letter : UNDECOMPOSABLE.entrySet()) {
            slug = slug.replace(letter.getKey(), letter.getValue());
        }
        return Normalizer.normalize(slug, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-|-$", "");
    }

    /**
     * Gives every spot a slug no other spot has. The first spot of a name gets the bare
     * name, a later one the country after it, and the id as well when that is taken too -
     * so a new spot added below its namesake leaves the address of the older one alone.
     */
    public static List<Spot> assign(List<Spot> spots) {
        Set<String> taken = new HashSet<>();
        List<Spot> result = new ArrayList<>(spots.size());
        for (Spot spot : spots) {
            String name = slugify(spot.name());
            String withCountry = slugify(spot.name() + " " + spot.country());
            String slug = Stream.of(name, withCountry)
                    .filter(candidate -> !isNumber(candidate) && !taken.contains(candidate))
                    .findFirst()
                    .orElseGet(() -> slugify(withCountry + " spot " + spot.wgId()));
            taken.add(slug);
            result.add(spot.withSlug(slug));
        }
        return result;
    }

    /** An address made of digits only is a spot id, and an empty one is no address */
    private static boolean isNumber(String slug) {
        return slug.chars().allMatch(Character::isDigit);
    }
}
