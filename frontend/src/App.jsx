// frontend/src/App.jsx
import { useEffect, useRef, useState } from "react";
import * as faceapi from "face-api.js";

function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [errorMsg, setErrorMsg] = useState("");
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [statusText, setStatusText] = useState("Waiting for camera…");

  const [people, setPeople] = useState([]); // { id, name, descriptors: Float32Array[] }
  const [emotionPhotos, setEmotionPhotos] = useState({}); // { [personId]: { [emotion]: dataUrl } }

  const EMOTIONS = ["happy", "sad", "angry", "surprised", "disgusted", "fearful", "neutral"];
  const PERSON_COLORS = ["#00ffd5", "#ff4d6a", "#ffd166", "#4ade80", "#7b61ff", "#f97316"];

  const emotionPhotosRef = useRef({});
  const peopleRef = useRef([]);
  const [selectedEmotion, setSelectedEmotion] = useState(null);
  const [selectedPersonId, setSelectedPersonId] = useState(null);
  const [autoAddPeople, setAutoAddPeople] = useState(true);
  const [continuousCapture, setContinuousCapture] = useState({});
  const [cameraOn, setCameraOn] = useState(true);
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(0);

  const handleResetAll = () => {
    if (selectedPersonId == null) return;

    setEmotionPhotos((prev) => {
      const updated = { ...prev };
      delete updated[selectedPersonId];
      return updated;
    });
  };



  const handleCapture = (personId, emotion) => {
    const videoEl = videoRef.current;
    if (!videoEl || videoEl.readyState < 2) return;

    const width = videoEl.videoWidth || 640;
    const height = videoEl.videoHeight || 480;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");

    // mirror horizontally so snapshot matches mirrored webcam
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(videoEl, 0, 0, width, height);
    ctx.restore();

    const dataUrl = canvas.toDataURL("image/png");

    setEmotionPhotos((prev) => {
      const prevPerson = prev[personId] || {};
      const prevList = prevPerson[emotion] || []; // now an array

      return {
        ...prev,
        [personId]: {
          ...prevPerson,
          [emotion]: [...prevList, dataUrl], // append new photo
        },
      };
    });
  };

  const handleDeleteEmotion = (emotion) => {
    if (selectedPersonId == null) return;

    setEmotionPhotos((prev) => {
      const personMap = { ...(prev[selectedPersonId] || {}) };
      delete personMap[emotion];
      return {
        ...prev,
        [selectedPersonId]: personMap,
      };
    });
  };

  const handleDeleteSinglePhoto = (personId, emotion, index) => {
    setEmotionPhotos((prev) => {
      const person = prev[personId];
      if (!person) return prev;

      const list = person[emotion] || [];
      const newList = list.filter((_, i) => i !== index);

      const newPerson = { ...person };
      if (newList.length === 0) {
        delete newPerson[emotion];
      } else {
        newPerson[emotion] = newList;
      }

      return {
        ...prev,
        [personId]: newPerson,
      };
    });
  };


  const handleDeletePerson = (id) => {
    const remaining = peopleRef.current.filter((p) => p.id !== id);

    setPeople(remaining);

    setEmotionPhotos((prev) => {
      const updated = { ...prev };
      delete updated[id];
      return updated;
    });

    setContinuousCapture((prev) => {
      const updated = { ...prev };
      delete updated[id];
      return updated;
    });


    setSelectedPersonId((prev) => {
      if (prev === id) {
        return remaining.length ? remaining[0].id : null;
      }
      return prev;
    });
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        setStatusText("Camera started. Loading models…");
        setCameraOn(true);
      }
    } catch (err) {
      console.error("Error accessing camera:", err);
      setErrorMsg("Cannot access camera. Check permissions and try again.");
      setStatusText("Camera error");
      setCameraOn(false);
    }
  };

  const currentPhotos =
    selectedPersonId != null && selectedEmotion
      ? emotionPhotos[selectedPersonId]?.[selectedEmotion] || []
      : [];


  // 1. Start camera
  useEffect(() => {
    startCamera();

    return () => {
      if (videoRef.current && videoRef.current.srcObject) {
        const tracks = videoRef.current.srcObject.getTracks();
        tracks.forEach((track) => track.stop());
      }
    };
  }, []);


  // 2. Load models
  useEffect(() => {
    async function loadModels() {
      try {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri("/models/tiny_face_detector"),
          faceapi.nets.ageGenderNet.loadFromUri("/models/age_gender_model"),
          faceapi.nets.faceExpressionNet.loadFromUri("/models/face_expression"),
          faceapi.nets.faceRecognitionNet.loadFromUri("/models/face_recognition"),
          faceapi.nets.faceLandmark68Net.loadFromUri("/models/face_landmark_68"),
        ]);


        setModelsLoaded(true);
        setStatusText("Models loaded. Looking for a face…");
      } catch (err) {
        console.error("Error loading models:", err);
        setErrorMsg("Failed to load AI models. Check console for details.");
        setStatusText("Model load error");
      }
    }

    loadModels();
  }, []);

  const matchOrCreatePerson = (descriptor) => {
    const threshold = 0.6; // smaller = stricter
    let bestPersonId = null;
    let bestDistance = Infinity;

    peopleRef.current.forEach((person) => {
      (person.descriptors || []).forEach((d) => {
        const dist = faceapi.euclideanDistance(d, descriptor);
        if (dist < bestDistance) {
          bestDistance = dist;
          bestPersonId = person.id;
        }
      });
    });

    // If match is good enough, return existing person
    if (bestPersonId !== null && bestDistance < threshold) {
      return bestPersonId;
    }

    // Auto-add disabled → don't create a new profile
    if (!autoAddPeople) {
      return null;
    }

    // Otherwise create a new person with the first free id (0, 1, 2, …)
    const existingIds = peopleRef.current.map((p) => p.id);
    let newId = 0;
    while (existingIds.includes(newId)) {
      newId++;
    }

    const newPerson = {
      id: newId,
      name: `Person ${newId + 1}`,
      descriptors: [descriptor],
      color: PERSON_COLORS[newId % PERSON_COLORS.length],
    };

    setPeople((prev) => [...prev, newPerson]);

    // Set first person as selected by default
    setSelectedPersonId((prev) => (prev == null ? newId : prev));

    return newId;
  };



  // 3. Detection loop
  useEffect(() => {
    if (!modelsLoaded || !cameraOn) return;
    if (!videoRef.current) return;


    const videoEl = videoRef.current;
    let intervalId = null;

    const startDetection = () => {
      const canvasEl = canvasRef.current;
      if (!canvasEl) return;

      const displaySize = {
        width: videoEl.videoWidth || 640,
        height: videoEl.videoHeight || 480,
      };

      canvasEl.width = displaySize.width;
      canvasEl.height = displaySize.height;
      const ctx = canvasEl.getContext("2d");

      // More sensitive detector
      const options = new faceapi.TinyFaceDetectorOptions({
        inputSize: 320,
        scoreThreshold: 0.5,
      });

      intervalId = setInterval(async () => {
        try {
          try {
            const detections = await faceapi
              .detectAllFaces(videoEl, options)
              .withFaceLandmarks()
              .withFaceDescriptors()
              .withAgeAndGender()
              .withFaceExpressions();

            ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

            if (detections.length === 0) {
              setStatusText("No face detected. Try facing the camera with good light.");
              return;
            }

            const resized = faceapi.resizeResults(detections, displaySize);
            // faceapi.draw.drawDetections(canvasEl, resized);

            // For now, status shows first face info
            const first = resized[0];
            const firstAge = Math.round(first.age);
            const firstExpressions = first.expressions;
            const firstEmotion = Object.keys(firstExpressions).reduce((a, b) =>
              firstExpressions[a] > firstExpressions[b] ? a : b
            );
            setStatusText(
              `Detected ${resized.length} face(s). First → Age ~ ${firstAge}, Emotion: ${firstEmotion}`
            );

            // Loop through each detected face
            resized.forEach((face, idx) => {
              const original = detections[idx]; // same index, has descriptor
              const descriptor = original.descriptor;

              // Find or create personId for this face
              const personId = matchOrCreatePerson(descriptor);

              const age = Math.round(face.age);
              const expressions = face.expressions;
              const mainEmotion = Object.keys(expressions).reduce((a, b) =>
                expressions[a] > expressions[b] ? a : b
              );

              // Auto-capture per person + emotion (only if we actually have a person profile)
              // Auto-capture per person + emotion (only if we actually have a person profile)
              if (personId !== null && personId !== undefined) {
                const personPhotos = emotionPhotosRef.current[personId] || {};
                const photosForEmotion = personPhotos[mainEmotion] || [];
                const isContinuous =
                  continuousCapture[personId] && continuousCapture[personId][mainEmotion];

                if (expressions[mainEmotion] > 0.7) {
                  if (isContinuous) {
                    // continuous mode → always append
                    handleCapture(personId, mainEmotion);
                  } else if (photosForEmotion.length === 0) {
                    // normal mode → only capture first time
                    handleCapture(personId, mainEmotion);
                  }
                }
              }


              // Draw label under the box
              const box = face.detection.box;

              // mirror horizontally: newX = width - (x + width)
              const mirroredX = displaySize.width - (box.x + box.width);
              const mirroredY = box.y;

              const personObj =
                personId !== null && personId !== undefined
                  ? peopleRef.current.find((p) => p.id === personId)
                  : null;

              const personName =
                personObj?.name || (personId == null ? "Unknown" : `Person ${personId + 1}`);
              const personColor = personObj?.color || "#00ffd5";

              const text = `${personName} | Age ~ ${age} | ${mainEmotion}`;



              // draw rectangle in that person's color
              ctx.strokeStyle = personColor;
              ctx.lineWidth = 3;
              ctx.strokeRect(mirroredX, mirroredY, box.width, box.height);

              // draw text near the top edge of that mirrored box
              ctx.font = "16px system-ui";
              ctx.fillStyle = personColor;
              ctx.strokeStyle = "rgba(0, 0, 0, 0.8)";
              ctx.lineWidth = 3;

              const textX = mirroredX;
              const textY = mirroredY > 20 ? mirroredY - 8 : mirroredY + 22;
              ctx.strokeText(text, textX, textY);
              ctx.fillText(text, textX, textY);


            });
          } catch (err) {
            console.error("Detection error:", err);
            setStatusText("Detection error (see console).");
          }
        } catch (err) {
          console.error("Detection error:", err);
          setStatusText("Detection error (see console).");
        }
      }, 300);
    };

    if (videoEl.readyState >= 2) {
      startDetection();
    } else {
      videoEl.addEventListener("loadeddata", startDetection);
    }

    return () => {
      videoEl.removeEventListener("loadeddata", startDetection);
      if (intervalId) clearInterval(intervalId);
    };
  }, [modelsLoaded, autoAddPeople, continuousCapture, cameraOn]);

  useEffect(() => {
    emotionPhotosRef.current = emotionPhotos;
  }, [emotionPhotos]);

  useEffect(() => {
    peopleRef.current = people;
  }, [people]);


  return (
    <div
      style={{
        width: "100vw",
        borderRadius: "0",
        margin: 0,
        padding: "0.2rem 0rem",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        background: "#050510",
        color: "#f8f8ff",
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
      }}
    >
      <h1 style={{ fontSize: "2rem", letterSpacing: "0.12em" }}>FACEAURA</h1>

      <p style={{ opacity: 0.8, maxWidth: 460, textAlign: "center" }}>
        Experimental AI that tries to guess your age and emotion from your webcam.
        Just for fun — it will be wrong a lot 😄
      </p>

      <p style={{ fontSize: "0.85rem", opacity: 0.8 }}>
        {statusText}
      </p>

      <div
        style={{
          position: "relative",
          width: "640px",
          maxWidth: "100%",
          borderRadius: "18px",
          overflow: "hidden",
          boxShadow: "0 0 28px rgba(0, 255, 200, 0.45)",
          border: "1px solid rgba(0, 255, 200, 0.7)",
          background: "#000",
        }}
      >
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          style={{
            width: "100%",
            display: "block",
            transform: "scaleX(-1)",
            transformOrigin: "center",
          }}

        />
        <canvas
          ref={canvasRef}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
          }}

        />
      </div>
      <button
        onClick={async () => {
          if (cameraOn) {
            if (videoRef.current && videoRef.current.srcObject) {
              const tracks = videoRef.current.srcObject.getTracks();
              tracks.forEach((t) => t.stop());
              videoRef.current.srcObject = null;
            }
            setCameraOn(false);
            setStatusText("Camera off");
          } else {
            await startCamera();
          }
        }}
        style={{
          marginTop: "0.4rem",
          padding: "0.3rem 0.9rem",
          borderRadius: "999px",
          border: "1px solid #888",
          background: cameraOn ? "rgba(0, 255, 213, 0.12)" : "transparent",
          color: "#f8f8ff",
          fontSize: "0.8rem",
          cursor: "pointer",
        }}
      >
        {cameraOn ? "Turn camera off" : "Turn camera on"}
      </button>


      {errorMsg && (
        <p style={{ color: "#ff6b6b", fontSize: "0.9rem", maxWidth: 420, textAlign: "center" }}>
          {errorMsg}
        </p>
      )}

      <div
        style={{
          display: "flex",
          gap: "0.75rem",
          alignItems: "center",
          justifyContent: "center",
          marginTop: "0.5rem",
          flexWrap: "wrap",
        }}
      >
        {people.length === 0 ? (
          <>
            <span style={{ fontSize: "0.8rem", opacity: 0.7 }}>
              No people yet – look at the camera to create Person 1.
            </span>
            <div
              onClick={() => setAutoAddPeople((prev) => !prev)}
              style={{
                padding: "0.35rem 0.7rem",
                borderRadius: "999px",
                border: autoAddPeople ? "1px solid #00ffd5" : "1px solid #555",
                background: autoAddPeople
                  ? "rgba(0, 255, 213, 0.08)"
                  : "transparent",
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                cursor: "pointer",
              }}
            >
              <span style={{ fontSize: "0.8rem" }}>
                {autoAddPeople ? "●" : "○"}
              </span>
              <span style={{ fontSize: "0.8rem" }}>Auto-add new people</span>
            </div>
          </>
        ) : (
          <>
            {people.map((person) => (
              <div
                key={person.id}
                style={{
                  padding: "0.35rem 0.7rem",
                  borderRadius: "999px",
                  border:
                    person.id === selectedPersonId
                      ? `1px solid ${person.color || "#00ffd5"}`
                      : "1px solid #555",
                  background:
                    person.id === selectedPersonId
                      ? "rgba(255, 255, 255, 0.04)"
                      : "transparent",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                }}
              >
                {/* existing person chip content stays the same */}
                <button
                  onClick={() => setSelectedPersonId(person.id)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#f8f8ff",
                    cursor: "pointer",
                    fontSize: "0.8rem",
                  }}
                >
                  {person.id === selectedPersonId ? "●" : "○"}
                </button>
                <input
                  value={person.name}
                  onChange={(e) =>
                    setPeople((prev) =>
                      prev.map((p) =>
                        p.id === person.id ? { ...p, name: e.target.value } : p
                      )
                    )
                  }
                  style={{
                    background: "transparent",
                    border: "none",
                    borderBottom: "1px solid #444",
                    color: "#f8f8ff",
                    fontSize: "0.8rem",
                    outline: "none",
                    padding: "0.05rem 0.2rem",
                    minWidth: "90px",
                  }}
                />

                <input
                  type="color"
                  value={person.color || "#00ffd5"}
                  onChange={(e) =>
                    setPeople((prev) =>
                      prev.map((p) =>
                        p.id === person.id ? { ...p, color: e.target.value } : p
                      )
                    )
                  }
                  style={{
                    width: 18,
                    height: 18,
                    border: "none",
                    padding: 0,
                    background: "transparent",
                    cursor: "pointer",
                  }}
                />

                <button
                  onClick={() => handleDeletePerson(person.id)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#ff4d6a",
                    cursor: "pointer",
                    fontSize: "0.8rem",
                    paddingLeft: "0.2rem",
                  }}
                  title="Delete person"
                >
                  ✕
                </button>
              </div>
            ))}

            <div
              onClick={() => setAutoAddPeople((prev) => !prev)}
              style={{
                padding: "0.35rem 0.7rem",
                borderRadius: "999px",
                border: autoAddPeople ? "1px solid #00ffd5" : "1px solid #555",
                background: autoAddPeople
                  ? "rgba(0, 255, 213, 0.08)"
                  : "transparent",
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                cursor: "pointer",
              }}
            >
              <span style={{ fontSize: "0.8rem" }}>
                {autoAddPeople ? "●" : "○"}
              </span>
              <span style={{ fontSize: "0.8rem" }}>Auto-add new people</span>
            </div>
          </>
        )}
      </div>

      <div
        style={{
          width: "100%",
          padding: "0.5rem 0.5rem 1rem",
          display: "flex",
          flexWrap: "wrap",
          gap: "1rem",
          justifyContent: "center",
          background: "#050510",
        }}
      >
        {EMOTIONS.map((emo) => {
          const photos = selectedPersonId != null
            ? (emotionPhotos[selectedPersonId]?.[emo] || [])
            : [];
          const hasPhotos = photos.length > 0;
          const lastPhoto = hasPhotos ? photos[photos.length - 1] : null;
          const isAuto =
            selectedPersonId != null &&
            continuousCapture[selectedPersonId] &&
            continuousCapture[selectedPersonId][emo];

          return (
            <div
              key={emo}
              style={{
                width: "140px",
                borderRadius: "12px",
                border: "1px solid rgba(0, 255, 200, 0.4)",
                padding: "0.5rem",
                background: "rgba(10, 10, 20, 0.95)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "0.4rem",
              }}
            >
              <span
                style={{
                  textTransform: "capitalize",
                  fontSize: "0.9rem",
                  letterSpacing: "0.04em",
                }}
              >
                {emo}
              </span>

              <div
                onClick={() => hasPhotos && setSelectedEmotion(emo)}
                style={{
                  width: "100%",
                  aspectRatio: "4 / 3",
                  borderRadius: "8px",
                  overflow: "hidden",
                  background: "#111",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "0.7rem",
                  opacity: 0.7,
                  cursor: hasPhotos ? "pointer" : "default",
                  border: hasPhotos ? "1px solid #00ffd5" : "1px solid transparent",
                }}
              >
                {hasPhotos ? (
                  <img
                    src={lastPhoto}
                    alt={`${emo} snapshot`}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                ) : (
                  "No photo yet"
                )}
              </div>

              <div
                style={{
                  display: "flex",
                  gap: "0.3rem",
                  marginTop: "0.1rem",
                }}
              >
                <button
                  onClick={() => handleDeleteEmotion(emo)}
                  disabled={!hasPhotos}
                  style={{
                    fontSize: "0.7rem",
                    padding: "0.25rem 0.5rem",
                    borderRadius: "999px",
                    border: "none",
                    cursor: hasPhotos ? "pointer" : "not-allowed",
                    background: hasPhotos ? "#ff4d6a" : "#555",
                    color: "#f8f8ff",
                    opacity: hasPhotos ? 1 : 0.6,
                  }}
                >
                  Clear
                </button>

                <button
                  onClick={() => {
                    if (selectedPersonId == null) return;
                    setContinuousCapture((prev) => {
                      const personMap = prev[selectedPersonId] || {};
                      return {
                        ...prev,
                        [selectedPersonId]: {
                          ...personMap,
                          [emo]: !personMap[emo],
                        },
                      };
                    });
                  }}
                  style={{
                    fontSize: "0.7rem",
                    padding: "0.25rem 0.6rem",
                    borderRadius: "999px",
                    border: "none",
                    cursor: selectedPersonId == null ? "not-allowed" : "pointer",
                    background: isAuto ? "#00ffd5" : "#333",
                    color: isAuto ? "#050510" : "#f8f8ff",
                  }}
                  disabled={selectedPersonId == null}
                >
                  {isAuto ? "Auto ON" : "Auto OFF"}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <button
        onClick={handleResetAll}
        style={{
          padding: "0.5rem 1rem",
          borderRadius: "999px",
          border: "1px solid #00ffd5",
          background: "transparent",
          color: "#00ffd5",
          cursor: "pointer",
          fontSize: "0.85rem",
        }}
      >
        Try Again – Reset All Emotions
      </button>


      <p style={{ fontSize: "0.75rem", opacity: 0.55 }}>
        Tips: sit ~0.5–1m from the camera, face it directly, and use decent lighting.
      </p>

      {selectedEmotion && currentPhotos.length > 0 && (
        <div
          onClick={() => setSelectedEmotion(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.75)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 999,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#050510",
              padding: "1rem",
              borderRadius: "16px",
              border: "1px solid #00ffd5",
              maxWidth: "90vw",
              maxHeight: "90vh",
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
              alignItems: "center",
            }}
          >
            <span
              style={{
                textTransform: "capitalize",
                fontSize: "1rem",
                letterSpacing: "0.06em",
              }}
            >
              {`${people.find((p) => p.id === selectedPersonId)?.name || "Unknown"
                } – ${selectedEmotion} Gallery`}
            </span>

            {/* BIG preview */}
            {currentPhotos[selectedPhotoIndex] && (
              <img
                src={currentPhotos[selectedPhotoIndex]}
                alt={`${selectedEmotion} large`}
                style={{
                  maxWidth: "100%",
                  maxHeight: "40vh",
                  borderRadius: "12px",
                  objectFit: "cover",
                }}
              />
            )}

            {/* THUMBNAILS */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.5rem",
                justifyContent: "center",
                maxHeight: "30vh",
                overflowY: "auto",
              }}
            >
              {currentPhotos.map((src, idx) => (
                <div
                  key={idx}
                  onClick={() => setSelectedPhotoIndex(idx)}
                  style={{
                    position: "relative",
                    width: 90,
                    height: 70,
                    borderRadius: "8px",
                    overflow: "hidden",
                    border:
                      idx === selectedPhotoIndex
                        ? "2px solid #00ffd5"
                        : "1px solid #333",
                    opacity: idx === selectedPhotoIndex ? 1 : 0.75,
                    cursor: "pointer",
                  }}
                >
                  <img
                    src={src}
                    alt={`${selectedEmotion} ${idx + 1}`}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      display: "block",
                    }}
                  />

                  {/* circular translucent X button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSinglePhoto(
                        selectedPersonId,
                        selectedEmotion,
                        idx
                      );
                      if (idx === selectedPhotoIndex) {
                        setSelectedPhotoIndex((prev) =>
                          Math.min(prev, currentPhotos.length - 2 <= 0 ? 0 : currentPhotos.length - 2)
                        );
                      }
                    }}
                    style={{
                      position: "absolute",
                      top: 4,
                      right: 4,
                      border: "none",
                      outline: "none",
                      width: 22,
                      height: 22,
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: "rgba(0, 0, 0, 0.65)",
                      color: "#f8f8ff",
                      cursor: "pointer",
                      fontSize: "0.7rem",
                      padding: 0,
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>

            <button
              onClick={() => setSelectedEmotion(null)}
              style={{
                marginTop: "0.25rem",
                padding: "0.4rem 0.9rem",
                borderRadius: "999px",
                border: "none",
                background: "#00ffd5",
                color: "#050510",
                cursor: "pointer",
                fontSize: "0.85rem",
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}


    </div>
  );
}

export default App;
