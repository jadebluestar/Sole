import os
import base64
import io
import hashlib
import random
from PIL import Image

try:
    import torch
    from torchvision import transforms
    TORCH_AVAILABLE = True
except ImportError:
    TORCH_AVAILABLE = False
    raise ImportError("PyTorch not available. Please set PYTHONPATH to your torch installation or install torch.")

MODEL_PATH = os.path.join(os.path.dirname(__file__), 'foot_model_full.pth')
IMG_SIZE = 224

_model = None
_device = None

def load_model():
    global _model, _device
    if _model is not None:
        return True
    if not os.path.exists(MODEL_PATH):
        raise FileNotFoundError(f"Model not found at {MODEL_PATH}")
    _device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    # The fix is right here:
    _model = torch.load(MODEL_PATH, map_location=_device, weights_only=False)
    _model.eval()
    print(f"✓ Real model loaded on {_device}")
    return True

def get_model():
    """Legacy wrapper for app.py – loads model and returns success boolean."""
    try:
        load_model()
        return True
    except Exception as e:
        print(f"Model load failed: {e}")
        return False
    
def preprocess_image(image_bytes):
    transform = transforms.Compose([
        transforms.Resize((IMG_SIZE, IMG_SIZE)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406],
                             std=[0.229, 0.224, 0.225])
    ])
    img = Image.open(io.BytesIO(image_bytes)).convert('RGB')
    return transform(img).unsqueeze(0)

def infer_image(image_b64: str):
    """
    Real inference using trained PyTorch model.
    Returns dict with grade, zones, risk, recommendations.
    """
    load_model()  # ensures model is loaded

    # Decode base64
    raw = image_b64.split(',')[1] if ',' in image_b64 else image_b64
    img_bytes = base64.b64decode(raw)

    # Preprocess
    input_tensor = preprocess_image(img_bytes).to(_device)

    # Run model
    with torch.no_grad():
        outputs = _model(input_tensor)
        probs = torch.softmax(outputs, dim=1)
        pred_class = torch.argmax(outputs, dim=1).item()
        confidence = float(probs[0][pred_class] * 100)

    # Map class (0‑3) to grade (1‑4) and overall risk (0‑100)
    grade = pred_class + 1
    risk_map = {1: 20, 2: 50, 3: 80, 4: 95}
    overall_risk = risk_map.get(grade, 50)  # adjust if needed

    # Heuristic per‑zone scores (can be improved later)
    zones = {
        'heel': max(0, min(100, overall_risk - 5)),
        'ball': max(0, min(100, overall_risk + 2)),
        'arch': max(0, min(100, overall_risk)),
        'toe': max(0, min(100, overall_risk - 3))
    }

    # Probabilities for each grade
    probabilities = {
        f'Grade {i+1}': round(float(probs[0][i] * 100), 1)
        for i in range(4)
    }

    # Simple rule‑based recommendations
    recommendations = []
    if overall_risk > 70:
        recommendations.append({
            'action': 'Consult podiatrist',
            'detail': f'High risk (Grade {grade}). Schedule a foot exam soon.'
        })
    else:
        recommendations.append({
            'action': 'Continue monitoring',
            'detail': 'Your foot health appears stable. Keep up daily checks.'
        })

    grade_labels = [
        'Superficial ulcer risk',
        'Deep ulcer risk',
        'Deep ulcer with abscess',
        'Gangrene — critical'
    ]

    # Return image for heatmap generation (used later in app.py)
    img = Image.open(io.BytesIO(img_bytes)).convert('RGB')

    return {
        'grade': grade,
        'grade_label': grade_labels[pred_class],
        'confidence': confidence,
        'overall_risk': overall_risk,
        'zones': zones,
        'probabilities': probabilities,
        'recommendations': recommendations,
        'image_for_heatmap': img,
    }

# ========== Helper functions (unchanged from your original model.py) ==========

def generate_heatmap(image: Image.Image, zones: dict) -> str:
    """
    Generate simplified heatmap overlay using PIL only (no numpy/cv2).
    Returns base64-encoded JPEG.
    """
    try:
        # Resize image to standard size
        img_resized = image.resize((300, 450), Image.LANCZOS)
    except Exception:
        img_resized = Image.new('RGB', (300, 450), (245, 245, 245))
    
    # Create overlay
    overlay = Image.new('RGBA', img_resized.size, (0, 0, 0, 0))
    from PIL import ImageDraw
    draw = ImageDraw.Draw(overlay)
    
    def risk_to_color(score: int) -> tuple:
        """Map risk score to RGBA heatmap color."""
        if score < 40:
            return (16, 185, 129, 100)  # Green
        elif score < 70:
            return (11, 158, 245, 120)  # Amber
        else:
            return (68, 68, 239, 140)  # Red
    
    # Zone regions
    zone_regions = {
        'toe': (40, 10, 260, 90),
        'ball': (30, 90, 270, 180),
        'arch': (50, 180, 250, 290),
        'heel': (40, 290, 260, 430),
    }
    
    # Draw colored ellipses for each zone
    for zone_name, (x1, y1, x2, y2) in zone_regions.items():
        zone_score = zones.get(zone_name, 50)
        color = risk_to_color(zone_score)
        draw.ellipse([x1, y1, x2, y2], fill=color, outline=color)
    
    # Composite overlay onto original
    img_resized = img_resized.convert('RGBA')
    blended = Image.alpha_composite(img_resized, overlay).convert('RGB')
    
    # Encode to base64 JPEG
    buf = io.BytesIO()
    blended.save(buf, format='JPEG', quality=88)
    heatmap_b64 = base64.b64encode(buf.getvalue()).decode('utf-8')
    
    return heatmap_b64


def calculate_baseline(scans: list) -> dict:
    """
    Calculate average zone scores from first 3 scans.
    """
    if len(scans) == 0:
        return {'heel': 0, 'ball': 0, 'arch': 0, 'toe': 0}
    
    n = min(3, len(scans))
    return {
        'heel': sum(s.heel for s in scans[:n]) / n,
        'ball': sum(s.ball for s in scans[:n]) / n,
        'arch': sum(s.arch for s in scans[:n]) / n,
        'toe': sum(s.toe for s in scans[:n]) / n,
    }


def calculate_baseline_diff(current_zones: dict, baseline: dict) -> dict:
    """
    Calculate percentage difference from baseline.
    """
    return {
        'heel': int((current_zones['heel'] - baseline['heel']) / max(baseline['heel'], 1) * 100),
        'ball': int((current_zones['ball'] - baseline['ball']) / max(baseline['ball'], 1) * 100),
        'arch': int((current_zones['arch'] - baseline['arch']) / max(baseline['arch'], 1) * 100),
        'toe': int((current_zones['toe'] - baseline['toe']) / max(baseline['toe'], 1) * 100),
    }


def calculate_trend(current_risk: int, previous_scans: list) -> tuple:
    """
    Calculate trend vs previous scan.
    Returns: (trend_direction, trend_percentage)
    """
    if not previous_scans or len(previous_scans) == 0:
        return ('new', 0.0)
    
    last_risk = previous_scans[0].overall_risk
    diff = current_risk - last_risk
    
    if abs(diff) <= 3:
        trend = 'stable'
    elif diff > 3:
        trend = 'increasing'
    else:
        trend = 'decreasing'
    
    pct = abs(diff) / max(last_risk, 1) * 100
    
    return (trend, round(pct, 1))

