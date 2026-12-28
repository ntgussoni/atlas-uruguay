"""Walking time along the streets of the whole country, from every home address to the nearest place of each kind."""
import numpy
import shapely
from pyproj import Transformer
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

# The same pace as the walking maps of Montevideo.
METRES_PER_MINUTE = 80
# Longer walks are not useful, so they all count as this many minutes.
LONGEST = 120
# Long straight roads get points in between, so a place joins the road where it really is.
STEP = 100
# Addresses and places farther than this from any street are left out.
OFF_ROAD = 1000
# Streets that touch nothing else would leave their residents without any service.
ISLAND = 200


def project(lon, lat):
    return numpy.column_stack(Transformer.from_crs(4326, 32721, always_xy=True).transform(lon, lat))


class Streets:
    def __init__(self, lines):
        """`lines` are street segments in degrees. Segments that share a point are connected."""
        lines = shapely.transform(shapely.get_parts(lines), lambda c: project(c[:, 0], c[:, 1]))
        lines = shapely.segmentize(lines[shapely.length(lines) > 0], STEP)
        points, owner = shapely.get_coordinates(lines, return_index=True)
        _, first, node = numpy.unique(numpy.round(points).astype(numpy.int64) @ numpy.array([10**8, 1]), return_index=True, return_inverse=True)
        self.points = points[first]
        same = owner[1:] == owner[:-1]
        a, b = node[:-1][same], node[1:][same]
        metres = numpy.maximum(numpy.hypot(*(points[1:] - points[:-1])[same].T), 0.01)
        # The shortest of repeated edges, not their sum.
        low, high = numpy.minimum(a, b), numpy.maximum(a, b)
        order = numpy.lexsort((metres, high, low))
        low, high, metres = low[order], high[order], metres[order]
        keep = numpy.ones(len(low), bool)
        keep[1:] = (low[1:] != low[:-1]) | (high[1:] != high[:-1])
        keep &= low != high
        count = len(first)
        self.graph = coo_matrix((metres[keep], (low[keep], high[keep])), shape=(count, count)).tocsr()
        _, part = connected_components(self.graph, directed=False)
        self.usable = numpy.flatnonzero(numpy.bincount(part)[part] >= min(ISLAND, count))
        self.tree = cKDTree(self.points[self.usable])

    def nearest(self, points):
        metres, index = self.tree.query(points, distance_upper_bound=OFF_ROAD)
        return numpy.where(numpy.isfinite(metres), self.usable[numpy.minimum(index, len(self.usable) - 1)], -1), metres

    def minutes(self, homes, places):
        """Minutes from each home, a pair from `nearest`, to the closest of the places."""
        node, offset = self.nearest(places)
        found = node >= 0
        count = self.graph.shape[0]
        if not found.any():
            return numpy.full(len(homes[0]), float(LONGEST))
        # One extra point, joined to every place, turns many starts into a single search.
        rows, columns = self.graph.nonzero()
        starts, inverse = numpy.unique(node[found], return_inverse=True)
        first = numpy.full(len(starts), numpy.inf)
        numpy.minimum.at(first, inverse, numpy.maximum(offset[found], 0.01))
        joined = coo_matrix((numpy.concatenate([self.graph.data, first]),
                             (numpy.concatenate([rows, numpy.full(len(starts), count)]), numpy.concatenate([columns, starts]))), shape=(count + 1, count + 1)).tocsr()
        reach = dijkstra(joined, directed=False, indices=count, limit=LONGEST * METRES_PER_MINUTE)
        home, extra = homes
        metres = numpy.where(home >= 0, reach[numpy.maximum(home, 0)] + extra, numpy.inf)
        return numpy.minimum(metres / METRES_PER_MINUTE, LONGEST)


def middle(values, weights):
    """The value that leaves half of the weight on each side."""
    values, weights = numpy.asarray(values, float), numpy.asarray(weights, float)
    good = numpy.isfinite(values) & (weights > 0)
    if not good.any():
        return None
    order = numpy.argsort(values[good])
    total = numpy.cumsum(weights[good][order])
    return float(values[good][order][numpy.searchsorted(total, total[-1] / 2)])
