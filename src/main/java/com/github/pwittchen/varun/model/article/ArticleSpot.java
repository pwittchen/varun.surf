package com.github.pwittchen.varun.model.article;

import com.github.pwittchen.varun.model.live.CurrentConditions;
import com.github.pwittchen.varun.model.map.Coordinates;

import java.util.List;

/**
 * The live data of a spot an article shows: what its widgets draw.
 */
public record ArticleSpot(
        int wgId,
        String slug,
        String name,
        Coordinates coordinates,
        CurrentConditions currentConditions,
        List<Hour> hours
) {
    public record Hour(String time, double wind, double gusts, String direction) {
    }
}
