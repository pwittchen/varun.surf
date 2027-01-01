package com.github.pwittchen.varun.model.article;

import java.util.stream.IntStream;

/**
 * When a spot has wind, month by month.
 *
 * @param spot   slug of the spot
 * @param months a digit per month from January: 0 off season, 1 good, 2 high season
 */
public record SpotSeason(String spot, double lat, double lon, String months) {

    public static final int GOOD = 1;
    public static final int PEAK = 2;

    /** The twelve levels, January first. */
    public IntStream levels() {
        return months.chars().map(Character::getNumericValue);
    }
}
