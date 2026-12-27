import { describe, expect, it } from 'vitest'
import { parseOverpass, parsePhoton } from './nearby'

describe('nearby parsers', () => {
  it('reads named Photon restaurant features near the origin', () => {
    const spots = parsePhoton(
      {
        features: [
          {
            properties: { name: 'Osteria Mare', osm_id: 1, osm_type: 'N', osm_value: 'restaurant', city: 'San Francisco', state: 'California' },
            geometry: { coordinates: [-122.4075, 37.7999] },
          },
        ],
      },
      37.7999,
      -122.4075,
    )
    expect(spots).toHaveLength(1)
    expect(spots[0]?.name).toBe('Osteria Mare')
    expect(spots[0]?.state).toBe('CA')
  })

  it('reads named Overpass nodes and skips unnamed places', () => {
    const spots = parseOverpass(
      {
        elements: [
          { id: 1, type: 'node', lat: 37.7999, lon: -122.4075, tags: { name: 'Harbor', amenity: 'restaurant', 'addr:city': 'San Francisco' } },
          { id: 2, type: 'node', lat: 37.7999, lon: -122.4075, tags: { amenity: 'cafe' } },
        ],
      },
      37.7999,
      -122.4075,
    )
    expect(spots.map((spot) => spot.name)).toEqual(['Harbor'])
  })
})
