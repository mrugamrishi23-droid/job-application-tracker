from fastapi import FastAPI
from pydantic import BaseModel, Field
import re

app = FastAPI(title="Job Tracker NLP", version="1.0.0")

SKILLS = [
    "Python", "Java", "JavaScript", "TypeScript", "C", "C++", "C#", "Go", "Rust",
    "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "DynamoDB", "SQLite",
    "HTML", "CSS", "Tailwind CSS", "React", "Next.js", "Angular", "Vue", "Node.js",
    "Express", "NestJS", "Django", "Flask", "FastAPI", "Spring Boot", ".NET",
    "REST API", "GraphQL", "Microservices", "Docker", "Kubernetes", "Terraform",
    "AWS", "Azure", "Google Cloud", "CI/CD", "Git", "GitHub Actions", "Linux",
    "Machine Learning", "Deep Learning", "NLP", "TensorFlow", "PyTorch",
    "Scikit-learn", "Pandas", "NumPy", "Matplotlib", "Power BI", "Tableau", "Excel",
    "Data Analysis", "Data Visualization", "ETL", "Apache Spark", "Kafka",
    "Jest", "Pytest", "Playwright", "Cypress", "Selenium", "Unit Testing",
    "Agile", "Scrum", "Jira", "Figma", "Communication", "Leadership",
    "Problem Solving", "Critical Thinking", "Teamwork", "Collaboration",
    "Time Management", "Adaptability", "Stakeholder Management", "Presentation",
    "Customer Focus", "Analytical Thinking", "Attention to Detail"
]
NORMALIZED = {s.lower(): s for s in SKILLS}

class TextInput(BaseModel):
    text: str = Field(min_length=1, max_length=100000)

class MatchInput(BaseModel):
    jd_text: str = Field(min_length=1, max_length=100000)
    resume_text: str = Field(min_length=1, max_length=100000)

def extract(text: str) -> list[str]:
    found = []
    lowered = text.lower()
    for skill in SKILLS:
        pattern = r"(?<![a-z0-9])" + re.escape(skill.lower()) + r"(?![a-z0-9])"
        if re.search(pattern, lowered):
            found.append(skill)
    return found

@app.get("/health")
def health():
    return {"status": "ok", "service": "nlp"}

@app.post("/keywords")
def keywords(payload: TextInput):
    return {"skills": extract(payload.text)}

@app.post("/match-score")
def match_score(payload: MatchInput):
    required = extract(payload.jd_text)
    resume = set(extract(payload.resume_text))
    matched = [skill for skill in required if skill in resume]
    missing = [skill for skill in required if skill not in resume]
    score = round((len(matched) / len(required) * 100) if required else 0.0, 2)
    return {"match_score": score, "matched_skills": matched, "missing_skills": missing}
