package main

import (
	"encoding/json"
	"math"
	"net/url"
	"regexp"
	"strings"
)

var hexColorPattern = regexp.MustCompile(`^#[[:xdigit:]]{6}$`)
var parameterPattern = regexp.MustCompile(`^[abcdkmnpqrs]$`)

type PlotItem struct {
	ID         string
	Mode       string
	Expression string
	Second     string
	Min        string
	Max        string
	Color      string
}
type PlotModel struct {
	Items                                               []PlotItem
	Params                                              map[string]float64
	XMin, XMax, YMin, YMax                              float64
	Integral                                            []float64
	Tangent, Probe                                      *float64
	Grid, Axes, Derivative, Primitive, Normal, Features bool
}
type GeometryNode struct {
	ID, Kind, Name, Color string
	Refs                  []string
	Point                 []float64
	Parameter             float64
}
type GeometryModel struct {
	Mode                      string
	Nodes                     []GeometryNode
	Scale                     float64
	Grid, Measurements, Marks bool
}
type SolidAnchor struct {
	Kind            string
	Index, Triangle int
	T               float64
	Weights         []float64
}
type SolidModel struct {
	Kind, Expression, YExpression, ZExpression string
	Dimensions, Plane, Domain                  []float64
	Yaw, Pitch, Perspective, Opacity           float64
	Section, Hidden, Axes                      bool
	Anchors                                    []SolidAnchor
}
type Paper struct {
	Background string    `json:"background"`
	Step       float64   `json:"step"`
	Major      int       `json:"major"`
	Color      string    `json:"color"`
	Ink        string    `json:"ink"`
	Opacity    float64   `json:"opacity"`
	Snap       bool      `json:"snap"`
	Axes       bool      `json:"axes"`
	Unit       float64   `json:"unit"`
	Origin     []float64 `json:"origin"`
}

func (p Paper) valid() bool {
	return (p.Background == "dots" || p.Background == "grid" || p.Background == "lines" || p.Background == "plain" || p.Background == "isometric") && p.Step >= 8 && p.Step <= 100 && (p.Major == 0 || p.Major == 5 || p.Major == 10) && hexColorPattern.MatchString(p.Color) && hexColorPattern.MatchString(p.Ink) && p.Opacity >= 0.05 && p.Opacity <= 1 && p.Unit >= 0.01 && p.Unit <= 100 && len(p.Origin) == 2 && within(p.Origin, 1e8)
}

type EquationModel struct {
	Input  string
	Steps  []string
	Answer bool
}
type CalculatorEntry struct {
	Input       string
	Approximate bool
}
type boardData struct {
	Calculator       *CalculatorEntry
	FormulaInput     string
	Equation         *EquationModel
	Paper            *Paper
	Plot             *PlotModel
	Geometry         *GeometryModel
	Solid            *SolidModel
	FontSize         float64
	Background, Role string
	Reverse          bool
}

func bounded(v, limit float64) bool { return !math.IsNaN(v) && math.Abs(v) <= limit }
func within(values []float64, limit float64) bool {
	for _, v := range values {
		if !bounded(v, limit) {
			return false
		}
	}
	return true
}
func interval(lo, hi float64) bool {
	return bounded(lo, 1e6) && bounded(hi, 1e6) && hi-lo >= .001 && hi-lo <= 1e6
}
func validatePlot(p *PlotModel) bool {
	if p == nil || len(p.Items) > 12 || len(p.Params) > 13 || !interval(p.XMin, p.XMax) || !interval(p.YMin, p.YMax) {
		return false
	}
	if len(p.Integral) != 0 && (len(p.Integral) != 2 || !within(p.Integral, 1e6)) {
		return false
	}
	if p.Tangent != nil && !bounded(*p.Tangent, 1e6) || p.Probe != nil && !bounded(*p.Probe, 1e6) {
		return false
	}
	for name, value := range p.Params {
		if !parameterPattern.MatchString(name) || !bounded(value, 10000) {
			return false
		}
	}
	for _, item := range p.Items {
		switch item.Mode {
		case "function", "piecewise", "implicit", "polar", "parametric", "table":
		default:
			return false
		}
		max := 600
		if item.Mode == "table" {
			max = 8000
		}
		if item.Mode == "piecewise" {
			max = 4800
		}
		if !uuidPattern.MatchString(item.ID) || !hexColorPattern.MatchString(item.Color) || len(item.Expression) > max || len(item.Second) > 600 || len(item.Min) > 100 || len(item.Max) > 100 {
			return false
		}
	}
	return true
}

var refsFor = map[string]int{
	"point": 0, "segment": 2, "line": 2, "ray": 2, "vector": 2, "vectorSum": 2, "vectorDiff": 2, "vectorProjection": 2, "vectorCopy": 2, "vectorDot": 2, "vectorAngle": 2, "angle": 3, "polygon": 3,
	"regular": 2, "circle": 2, "disk": 2, "ellipse": 3, "arc": 3, "chord": 3, "sector": 3,
	"midpoint": 2, "parallel": 3, "perpendicular": 3, "bisector": 3, "median": 3, "altitude": 3,
	"perpBisector": 2, "circumcircle": 3, "incircle": 3, "tangent": 2, "intersection": 2,
	"central": 2, "reflection": 3, "rotation": 2, "translation": 3, "dilation": 2,
}

func validateGeometry(g *GeometryModel) bool {
	if g == nil || (g.Mode != "" && g.Mode != "vectors") || len(g.Nodes) > 150 || g.Scale < 1 || g.Scale > 250 {
		return false
	}
	nodes := make(map[string]GeometryNode, len(g.Nodes))
	for _, node := range g.Nodes {
		n, ok := refsFor[node.Kind]
		if !ok || (!uuidPattern.MatchString(node.ID)) || (!bounded(node.Parameter, 10000)) || len(node.Name) > 80 || node.Color != "" && !hexColorPattern.MatchString(node.Color) {
			return false
		}
		if node.Kind == "polygon" {
			if len(node.Refs) < n || len(node.Refs) > 20 {
				return false
			}
		} else if len(node.Refs) != n {
			return false
		}
		if _, duplicate := nodes[node.ID]; duplicate {
			return false
		}
		if node.Kind == "point" && (len(node.Point) != 2 || !within(node.Point, 10000)) {
			return false
		}
		nodes[node.ID] = node
	}
	states := make(map[string]int, len(nodes))
	var visit func(string) bool
	visit = func(id string) bool {
		if states[id] == 1 {
			return false
		}
		if states[id] == 2 {
			return true
		}
		node, exists := nodes[id]
		if !exists {
			return false
		}
		states[id] = 1
		for _, ref := range node.Refs {
			if !visit(ref) {
				return false
			}
		}
		states[id] = 2
		return true
	}
	for id := range nodes {
		if !visit(id) {
			return false
		}
	}
	return true
}
func validateSolid(s *SolidModel) bool {
	if s == nil {
		return false
	}
	switch s.Kind {
	case "cube", "box", "prism", "pyramid", "cylinder", "cone", "sphere", "plane", "line", "vector", "surface", "parametric":
	default:
		return false
	}
	if len(s.Dimensions) != 3 || len(s.Plane) != 4 || len(s.Domain) != 4 || !within(s.Dimensions, 100) || !within(s.Plane, 10000) || !within(s.Domain, 10000) {
		return false
	}
	if s.Opacity < 0 || s.Opacity > 1 || s.Perspective < 0 || s.Perspective > 100 || !bounded(s.Yaw, 100000) || !bounded(s.Pitch, 10) {
		return false
	}
	if len(s.Expression) > 600 || len(s.YExpression) > 600 || len(s.ZExpression) > 600 {
		return false
	}
	if len(s.Anchors) > 3 {
		return false
	}
	for _, point := range s.Anchors {
		if point.Index < 0 || point.Index >= 4096 {
			return false
		}
		switch point.Kind {
		case "vertex":
		case "edge":
			if point.T < 0 || point.T > 1 {
				return false
			}
		case "face":
			if point.Triangle < 0 || point.Triangle > 20 || len(point.Weights) != 3 {
				return false
			}
			sum := 0.0
			for _, weight := range point.Weights {
				if weight < 0 || weight > 1 {
					return false
				}
				sum += weight
			}
			if math.Abs(sum-1) > 1e-6 {
				return false
			}
		default:
			return false
		}
	}
	return true
}
func validCalculatorInput(input string) bool {
	return strings.TrimSpace(input) != "" && len(input) <= 2000
}
func validData(b objectShape) bool {
	if b.Color != "" && !hexColorPattern.MatchString(b.Color) || b.Fill != "" && !hexColorPattern.MatchString(b.Fill) || b.Weight < 0 || b.Weight > 200 {
		return false
	}
	if b.Kind == "link" {
		u, err := url.ParseRequestURI(b.URL)
		if err != nil || len(b.URL) > 4000 || u.Hostname() == "" || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") || strings.ContainsAny(b.URL, "\\ \t\n\r") || len(b.Text) > 1000 {
			return false
		}
	}
	if b.Kind == "page" && (b.Page != "main" && !uuidPattern.MatchString(b.Page) || !validName(b.Text)) {
		return false
	}
	if b.Kind == "pdf" && (b.PDFPage < 0 || b.PDFPage > 10000) {
		return false
	}
	if b.Kind == "formula" && len(b.Text) > 12000 {
		return false
	}
	raw := strings.TrimSpace(string(b.Data))
	var data boardData
	if raw != "" && raw != "null" && json.Unmarshal(b.Data, &data) != nil {
		return false
	}
	if data.Calculator != nil && (b.Kind != "formula" || !validCalculatorInput(data.Calculator.Input) || data.Equation != nil || data.FormulaInput != "") {
		return false
	}
	if data.FormulaInput != "" && (b.Kind != "formula" || len(data.FormulaInput) > 12000 || data.Equation != nil) {
		return false
	}
	if data.Equation != nil {
		if b.Kind != "formula" || len(data.Equation.Input) > 2000 || len(data.Equation.Steps) > 16 {
			return false
		}
		for _, step := range data.Equation.Steps {
			if len(step) > 2000 {
				return false
			}
		}
	}
	if data.Paper != nil && !data.Paper.valid() {
		return false
	}
	if data.FontSize < 0 || data.FontSize > 120 {
		return false
	}
	if data.Background != "" && data.Background != "dots" && data.Background != "grid" && data.Background != "lines" && data.Background != "plain" && data.Background != "isometric" {
		return false
	}
	switch b.Kind {
	case "plot":
		return validatePlot(data.Plot)
	case "geometry":
		return validateGeometry(data.Geometry)
	case "solid":
		return validateSolid(data.Solid)
	}
	return true
}
